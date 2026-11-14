import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { Server } from 'socket.io';
import type { ClientToServerEvents, Lobby, LobbyPlayer, ServerToClientEvents } from '@worduel/shared';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nicknameOf(value: unknown): string | null {
  if (!isObject(value) || typeof value.nickname !== 'string') return null;
  const nickname = value.nickname.trim();
  return nickname.length > 0 && nickname.length <= 20 && !/[\u0000-\u001f\u007f]/.test(nickname) ? nickname : null;
}

export function createWorduelServer() {
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/health') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    transports: ['websocket'],
    pingInterval: 5000,
    pingTimeout: 10000,
  });
  const rooms = new Map<string, LobbyPlayer[]>();

  function broadcast(code: string, notice?: string) {
    const players = rooms.get(code);
    if (!players) return;
    const lobby: Lobby = { code, players, ...(notice ? { notice } : {}) };
    for (const player of players) io.to(player.id).emit('room:update', lobby);
  }

  io.on('connection', (socket) => {
    let roomCode: string | null = null;

    socket.on('room:create', (input, reply) => {
      if (typeof reply !== 'function') return;
      const nickname = nicknameOf(input);
      if (!nickname) return reply({ ok: false, error: 'Enter a nickname of up to 20 characters.' });
      if (roomCode) return reply({ ok: false, error: 'Leave your current room first.' });
      let code: string;
      do code = randomInt(36 ** 6).toString(36).toUpperCase().padStart(6, '0');
      while (rooms.has(code));
      const players = [{ id: socket.id, nickname, ready: false }];
      rooms.set(code, players);
      roomCode = code;
      reply({ ok: true, lobby: { code, players } });
    });

    socket.on('room:join', (input, reply) => {
      if (typeof reply !== 'function') return;
      const nickname = nicknameOf(input);
      if (!nickname) return reply({ ok: false, error: 'Enter a nickname of up to 20 characters.' });
      if (roomCode) return reply({ ok: false, error: 'Leave your current room first.' });
      if (!isObject(input) || typeof input.code !== 'string' || !/^[A-Z0-9]{6}$/.test(input.code.trim().toUpperCase())) {
        return reply({ ok: false, error: 'Enter a six-character room code.' });
      }
      const code = input.code.trim().toUpperCase();
      const players = rooms.get(code);
      if (!players) return reply({ ok: false, error: 'Room not found. Check the code and try again.' });
      if (players.length >= 2) return reply({ ok: false, error: 'This room is full.' });
      players.forEach((player) => { player.ready = false; });
      players.push({ id: socket.id, nickname, ready: false });
      roomCode = code;
      reply({ ok: true, lobby: { code, players } });
      broadcast(code);
    });

    socket.on('room:ready', (input, reply) => {
      if (typeof reply !== 'function') return;
      if (!isObject(input) || typeof input.ready !== 'boolean') {
        return reply({ ok: false, error: 'Invalid ready status.' });
      }
      const players = roomCode ? rooms.get(roomCode) : undefined;
      const player = players?.find((member) => member.id === socket.id);
      if (!players || !player || !roomCode) return reply({ ok: false, error: 'You are not in a room.' });
      if (players.length !== 2) return reply({ ok: false, error: 'Wait for another player to join.' });
      player.ready = input.ready;
      reply({ ok: true });
      broadcast(roomCode);
    });

    socket.on('disconnect', () => {
      if (!roomCode) return;
      const players = rooms.get(roomCode);
      if (!players) return;
      const remaining = players.filter((player) => player.id !== socket.id);
      if (remaining.length === 0) {
        rooms.delete(roomCode);
        return;
      }
      remaining.forEach((player) => { player.ready = false; });
      rooms.set(roomCode, remaining);
      broadcast(roomCode, 'The other player left. Waiting for a friend.');
    });
  });
  return { server, io };
}
