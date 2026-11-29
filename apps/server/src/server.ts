import { createServer } from 'node:http';
import type { Pool } from 'pg';
import { Server } from 'socket.io';
import type { ClientToServerEvents, Result, ServerToClientEvents, Snapshot } from '@worduel/shared';
import { CommandError, createDuelService, type Actor } from './duel.js';
import { authenticateGuest, handleGuestRequest } from './guest.js';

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

export function createWorduelServer(pool: Pool, options: { now?: () => number; pickTarget?: () => string } = {}) {
  const server = createServer(async (request, response) => {
    try {
      if (request.method === 'GET' && request.url === '/health') {
        await pool.query('SELECT 1');
        response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok"}');
      } else if (!await handleGuestRequest(pool, request, response)) {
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
  const currentSocket = new Map<string, string>();
  const duel = createDuelService(pool, (id) => currentSocket.has(id), options.now, options.pickTarget);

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
    socket.on('disconnect', () => { if (actor.isCurrent()) currentSocket.delete(playerId); });

    async function respond<T>(reply: (result: Result<T>) => void, action: () => Promise<{
      data: T; updates: { playerId: string; snapshot: Snapshot }[];
    }>) {
      if (typeof reply !== 'function') return;
      try {
        if (!actor.isCurrent()) throw new CommandError('UNAUTHORIZED', 'This connection was replaced.');
        const { data, updates } = await action();
        if (actor.isCurrent()) reply({ ok: true, data });
        for (const update of updates) {
          const target = currentSocket.get(update.playerId);
          if (target) io.to(target).emit('state:update', update.snapshot);
        }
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
    socket.on('room:ready', (input, reply) => respond(reply, () => {
      const { roomId, ready } = fields(input);
      if (typeof ready !== 'boolean') throw new CommandError('INVALID_INPUT', 'Expected a Ready boolean.');
      return duel.setReady(actor, idOf(roomId), ready);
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
  return { server, io };
}
