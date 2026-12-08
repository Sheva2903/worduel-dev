import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Guest } from '@worduel/shared';
import type { Pool } from 'pg';

export type { Guest } from '@worduel/shared';

export class HttpError extends Error {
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

export async function requireGuest(pool: Pool, request: IncomingMessage): Promise<Guest> {
  const credential = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
  const guest = await authenticateGuest(pool, credential);
  if (!guest) throw new HttpError(401, 'UNAUTHORIZED', 'Valid guest credentials are required.');
  return guest;
}

export async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  // Keep the socket open to send a 413 when the body exceeds the limit.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 2048) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Send a valid JSON body.');
  }
}

async function readNickname(request: IncomingMessage): Promise<string> {
  const input = await readJson(request);
  const value = input && typeof input === 'object' && 'nickname' in input ? input.nickname : null;
  const nickname = typeof value === 'string' ? value.trim() : '';
  if (!nickname || nickname.length > 20 || /[\p{Cc}\p{Cs}]/u.test(nickname)) {
    throw new HttpError(400, 'INVALID_NICKNAME', 'Enter a nickname of up to 20 characters.');
  }
  return nickname;
}

export function sendJson(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

export function sendHttpError(request: IncomingMessage, response: ServerResponse, error: unknown) {
  request.resume();
  if (!(error instanceof HttpError)) throw error;
  if (error.status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
  sendJson(response, error.status, { code: error.code, message: error.message });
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
      const guest = await requireGuest(pool, request);
      const nickname = await readNickname(request);
      await pool.query('UPDATE guests SET nickname = $1 WHERE id = $2', [nickname, guest.playerId]);
      sendJson(response, 200, { playerId: guest.playerId, nickname });
    }
  } catch (error) {
    sendHttpError(request, response, error);
  }
  return true;
}
