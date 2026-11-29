import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Guest, GuestSession } from '@worduel/shared';
import type { Pool } from 'pg';

export type { Guest } from '@worduel/shared';

class GuestRequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function verifier(credential: string): Buffer {
  return createHash('sha256').update(credential).digest();
}

export async function authenticateGuest(pool: Pool, credential: unknown): Promise<Guest | null> {
  if (typeof credential !== 'string' || credential.length !== 43 || /[^\w-]/.test(credential)) return null;
  const { rows } = await pool.query<Guest>('SELECT id AS "playerId", nickname FROM guests WHERE token_hash = $1', [
    verifier(credential),
  ]);
  return rows[0] ?? null;
}

async function readNickname(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let length = 0;
  // Keep the socket open to send a 413 when the body exceeds the limit.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 2048) throw new GuestRequestError(413, 'PAYLOAD_TOO_LARGE', 'Guest request body is too large.');
    chunks.push(chunk);
  }
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new GuestRequestError(400, 'INVALID_JSON', 'Send a valid JSON body.');
  }
  const value = input && typeof input === 'object' && 'nickname' in input ? input.nickname : null;
  const nickname = typeof value === 'string' ? value.trim() : '';
  if (!nickname || nickname.length > 20 || /[\p{Cc}\p{Cs}]/u.test(nickname)) {
    throw new GuestRequestError(400, 'INVALID_NICKNAME', 'Enter a nickname of up to 20 characters.');
  }
  return nickname;
}

function sendJson(response: ServerResponse, status: number, body: Guest | GuestSession | { code: string; message: string }) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

export async function handleGuestRequest(pool: Pool, request: IncomingMessage, response: ServerResponse): Promise<boolean> {
  const path = request.url?.split('?', 1)[0];
  const creating = request.method === 'POST' && path === '/guests';
  if (!creating && !(request.method === 'PATCH' && path === '/guest')) return false;

  try {
    if (creating) {
      const nickname = await readNickname(request);
      const playerId = randomUUID();
      const credential = randomBytes(32).toString('base64url');
      await pool.query('INSERT INTO guests (id, nickname, token_hash) VALUES ($1, $2, $3)', [
        playerId, nickname, verifier(credential),
      ]);
      sendJson(response, 201, { playerId, nickname, credential });
    } else {
      const credential = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
      const guest = await authenticateGuest(pool, credential);
      if (!guest) throw new GuestRequestError(401, 'UNAUTHORIZED', 'Valid guest credentials are required.');
      const nickname = await readNickname(request);
      await pool.query('UPDATE guests SET nickname = $1 WHERE id = $2', [nickname, guest.playerId]);
      sendJson(response, 200, { playerId: guest.playerId, nickname });
    }
  } catch (error) {
    request.resume();
    if (error instanceof GuestRequestError) {
      if (error.status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
      sendJson(response, error.status, { code: error.code, message: error.message });
    } else {
      console.error('Guest request failed:', error);
      sendJson(response, 500, { code: 'INTERNAL_ERROR', message: 'Guest request failed.' });
    }
  }
  return true;
}
