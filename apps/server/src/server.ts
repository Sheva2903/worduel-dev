import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';
import { Server } from 'socket.io';
import type { ClientToServerEvents, Result, ServerToClientEvents } from '@worduel/shared';
import { CommandError, createDuelService, resultRetentionMs, type Actor, type RoomWork, type Update } from './duel.js';
import { authenticateGuest, handleGuestRequest } from './guest.js';
import { handleHistoryRequest } from './history.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fields(input: unknown): Record<string, unknown> {
  if (typeof input !== 'object' || !input || Array.isArray(input)) {
    throw new CommandError('INVALID_INPUT', 'Expected an object.');
  }
  return input as Record<string, unknown>;
}

function idOf(value: unknown): string {
  if (typeof value !== 'string' || value.length !== 36 || !uuid.test(value)) throw new CommandError('INVALID_INPUT', 'Expected a UUID.');
  return value.toLowerCase();
}

export async function createWorduelServer(pool: Pool, { now = Date.now, pickTarget }: { now?: () => number; pickTarget?: () => string } = {}) {
  const currentSocket = new Map<string, string>();
  const duel = createDuelService(pool, (id) => currentSocket.has(id), now, pickTarget);
  const recoveryTime = now();
  const { rows: rooms } = await pool.query<{ id: string }>("SELECT id FROM rooms WHERE status <> 'closed'");
  const recovered: { roomId: string; next: number }[] = [];
  for (const { id } of rooms) {
    const { next } = await duel.reconcileRoom(id, recoveryTime);
    if (next !== null) recovered.push({ roomId: id, next });
  }

  const server = createServer(async (request, response) => {
    try {
      if (request.method === 'GET' && request.url === '/health') {
        await pool.query('SELECT 1');
        response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok"}');
      } else if (!await handleGuestRequest(pool, request, response) && !await handleHistoryRequest(pool, request, response)) {
        response.writeHead(404).end();
      }
    } catch (error) {
      console.error('HTTP request failed', error);
      if (!response.headersSent) response.writeHead(503, { 'Content-Type': 'application/json' });
      if (!response.writableEnded) response.end('{"code":"UNAVAILABLE","message":"Service temporarily unavailable."}');
    }
  });
  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { playerId: string }>(server, {
    transports: ['websocket'], pingInterval: 5000, pingTimeout: 10000, maxHttpBufferSize: 16 * 1024,
  });
  const timers = new Map<string, { timer: NodeJS.Timeout; at: number }>();
  const presence = new Map<string, Promise<void>>();
  let closing = false;

  function publish(updates: Update[]) {
    for (const { playerId, snapshot } of updates) {
      if (snapshot.phase === 'completed') {
        scheduleRoom(snapshot.roomId, Date.parse(snapshot.completedAt) + resultRetentionMs);
      }
      const target = currentSocket.get(playerId);
      if (target) io.to(target).emit('state:update', snapshot);
    }
  }

  function applyWork(roomId: string, work: RoomWork) {
    publish(work.updates);
    if (work.next !== null) scheduleRoom(roomId, work.next);
  }

  function scheduleRoom(roomId: string, at: number) {
    if (closing) return;
    const previous = timers.get(roomId);
    // An earlier wake can safely recompute the next event from committed state.
    if (previous && previous.at <= at) return;
    clearTimeout(previous?.timer);
    const timer = setTimeout(async () => {
      timers.delete(roomId);
      try {
        applyWork(roomId, await duel.reconcileRoom(roomId));
      } catch (error) {
        if (closing) return;
        console.error('Could not reconcile room', error);
        scheduleRoom(roomId, now() + 5000);
      }
    }, Math.max(0, at - now()));
    timers.set(roomId, { timer, at });
  }

  async function close() {
    closing = true;
    for (const { timer } of timers.values()) clearTimeout(timer);
    timers.clear();
    await io.close();
    await Promise.all(presence.values());
  }
  for (const { roomId, next } of recovered) scheduleRoom(roomId, next);

  function queuePresence(playerId: string, disconnected: boolean) {
    const event = { playerId, disconnected, at: now() };
    const work = (presence.get(playerId) ?? Promise.resolve()).then(async () => {
      while (!closing) {
        try {
          const room = await duel.changePresence(event);
          if (room) applyWork(room.roomId, room);
          return;
        } catch (error) {
          if (closing) return;
          console.error('Could not record room presence', error);
          await delay(1000);
        }
      }
    });
    presence.set(playerId, work);
    void work.then(() => { if (presence.get(playerId) === work) presence.delete(playerId); });
    return work;
  }

  io.use(async (socket, next) => {
    try {
      const guest = await authenticateGuest(pool, socket.handshake.auth?.credential);
      if (!guest) return next(Object.assign(new Error('Invalid guest credential.'), { data: { code: 'UNAUTHORIZED' } }));
      socket.data.playerId = guest.playerId;
      next();
    } catch (error) {
      console.error('Socket authentication failed', error);
      next(Object.assign(new Error('Service temporarily unavailable.'), { data: { code: 'UNAVAILABLE' } }));
    }
  });

  io.on('connection', (socket) => {
    const { playerId } = socket.data;
    const previous = currentSocket.get(playerId);
    currentSocket.set(playerId, socket.id);
    if (previous) io.sockets.sockets.get(previous)?.disconnect(true);
    const actor: Actor = { playerId, isCurrent: () => currentSocket.get(playerId) === socket.id };
    const ready = queuePresence(playerId, false);
    socket.on('disconnect', () => {
      if (!actor.isCurrent()) return;
      currentSocket.delete(playerId);
      if (!closing) void queuePresence(playerId, true);
    });

    async function respond<T>(reply: (result: Result<T>) => void, action: () => Promise<{
      data: T; updates: Update[];
    }>) {
      if (typeof reply !== 'function') return;
      try {
        await ready;
        if (!actor.isCurrent()) throw new CommandError('UNAUTHORIZED', 'This connection was replaced.');
        const { data, updates } = await action();
        if (actor.isCurrent()) reply({ ok: true, data });
        else if (!closing && !currentSocket.has(playerId)) void queuePresence(playerId, true);
        publish(updates);
      } catch (error) {
        if (error instanceof CommandError) reply({ ok: false, code: error.code, message: error.message });
        else {
          console.error('Socket command failed', error);
          reply({ ok: false, code: 'UNAVAILABLE', message: 'Service temporarily unavailable.' });
        }
      }
    }

    socket.on('room:create', (reply) => respond(reply, () => duel.createRoom(actor)));
    socket.on('room:join', (input, reply) => respond(reply, () => {
      const { code } = fields(input);
      const normalized = typeof code === 'string' ? code.trim().toUpperCase() : '';
      if (!/^[A-Z0-9]{6}$/.test(normalized)) throw new CommandError('INVALID_INPUT', 'Enter a six-character room code.');
      return duel.joinRoom(actor, normalized);
    }));
    socket.on('room:ready', (input, reply) => respond(reply, async () => {
      const { roomId, ready } = fields(input);
      if (typeof ready !== 'boolean') throw new CommandError('INVALID_INPUT', 'Expected a Ready boolean.');
      const change = await duel.setReady(actor, idOf(roomId), ready);
      if (change.data.phase === 'active') {
        scheduleRoom(change.data.roomId, Date.parse(change.data.deadline));
      }
      return change;
    }));
    socket.on('room:leave', (input, reply) => respond(reply, () => duel.leaveRoom(actor, idOf(fields(input).roomId))));
    socket.on('match:guess', (input, reply) => respond(reply, () => {
      const { matchId, submissionId, word } = fields(input);
      if (typeof word !== 'string' || word.length > 32) throw new CommandError('INVALID_GUESS', 'Enter a five-letter dictionary word.');
      return duel.submitGuess(actor, idOf(matchId), idOf(submissionId), word);
    }));
    socket.on('state:get', (input, reply) => respond(reply, () => {
      const { roomId, matchId } = fields(input);
      if ((roomId === undefined) === (matchId === undefined)) throw new CommandError('INVALID_INPUT', 'Specify one room or match ID.');
      return duel.getState(actor, roomId !== undefined ? { roomId: idOf(roomId) } : { matchId: idOf(matchId) });
    }));
  });
  return { server, io, close };
}
