import type { GuestSession, Lobby, Result } from '@worduel/shared';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@worduel/shared';

const guestSessionKey = 'worduel.guest-session.v1';
const requestTimeoutMs = 8_000;

export type GuestSessionStore = {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  remove(): Promise<void>;
};

export type LobbySocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type StoredGuestSession = GuestSession & { serverUrl: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGuestSession(value: unknown): value is GuestSession {
  return isObject(value) && typeof value.playerId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.playerId) &&
    typeof value.nickname === 'string' && typeof value.credential === 'string' &&
    /^[A-Za-z0-9_-]{43}$/.test(value.credential);
}

function isStoredGuestSession(value: unknown): value is StoredGuestSession {
  return isObject(value) && typeof value.serverUrl === 'string' && isGuestSession(value);
}

async function responseBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function requestGuest(
  url: string,
  method: 'POST' | 'PATCH',
  nickname: string,
  credential: string | undefined,
  signal: AbortSignal,
): Promise<{ response: Response; body: unknown }> {
  const timeout = new AbortController();
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    timeout.abort();
  }, requestTimeoutMs);
  const abortRequest = () => timeout.abort();
  signal.addEventListener('abort', abortRequest, { once: true });
  try {
    const response = await fetch(`${url}${method === 'POST' ? '/guests' : '/guest'}`, {
      method,
      signal: timeout.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
      },
      body: JSON.stringify({ nickname }),
    });
    return { response, body: await responseBody(response) };
  } catch (error) {
    if (expired) throw new Error('The server did not respond. Check your connection and try again.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abortRequest);
  }
}

function serviceMessage(body: unknown): string | null {
  if (!isObject(body) || typeof body.message !== 'string') return null;
  return body.message.slice(0, 200);
}

let profileQueue: Promise<void> = Promise.resolve();

export function getGuestSession(
  serverUrl: string,
  nickname: string,
  store: GuestSessionStore,
  signal: AbortSignal,
): Promise<GuestSession> {
  // The lobby and Journal share one SecureStore identity, even on simultaneous first use.
  const session = profileQueue.then(() => {
    if (signal.aborted) throw new Error('Guest request cancelled.');
    return loadGuestSession(serverUrl, nickname, store, signal);
  });
  profileQueue = session.then(() => undefined, () => undefined);
  return session;
}

async function loadGuestSession(
  serverUrl: string,
  nickname: string,
  store: GuestSessionStore,
  signal: AbortSignal,
): Promise<GuestSession> {
  let session: GuestSession | null = null;
  const stored = await store.read();
  if (stored) {
    try {
      const value: unknown = JSON.parse(stored);
      if (isStoredGuestSession(value) && value.serverUrl === serverUrl) session = value;
      else await store.remove();
    } catch {
      await store.remove();
    }
  }

  if (session) {
    const synced = await requestGuest(serverUrl, 'PATCH', nickname, session.credential, signal);
    if (synced.response.ok) {
      if (!isObject(synced.body) || synced.body.playerId !== session.playerId || synced.body.nickname !== nickname) {
        throw new Error('The server returned an invalid guest profile.');
      }
      const next = { ...session, nickname };
      await store.write(JSON.stringify({ ...next, serverUrl }));
      return next;
    }
    if (synced.response.status !== 401) {
      throw new Error(serviceMessage(synced.body) ?? 'Could not sync your nickname with the server.');
    }
    await store.remove();
  }

  const created = await requestGuest(serverUrl, 'POST', nickname, undefined, signal);
  if (!created.response.ok) {
    throw new Error(serviceMessage(created.body) ?? 'Could not create a guest profile.');
  }
  if (!isGuestSession(created.body) || created.body.nickname !== nickname) {
    throw new Error('The server returned an invalid guest profile.');
  }
  await store.write(JSON.stringify({ ...created.body, serverUrl }));
  return created.body;
}

export function createLobbySocket(serverUrl: string, credential: string): LobbySocket {
  return io(serverUrl, {
    auth: { credential },
    autoConnect: false,
    timeout: requestTimeoutMs,
    transports: ['websocket'],
  }) as LobbySocket;
}

export function connectLobbySocket(socket: LobbySocket): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => settle(new Error('The server did not respond. Check your connection and try again.')), requestTimeoutMs);
    function cleanup() {
      clearTimeout(timer);
      socket.off('connect', onConnect);
      socket.off('connect_error', onError);
      socket.off('disconnect', onDisconnect);
    }
    function settle(error?: Error) {
      cleanup();
      if (error) reject(error);
      else resolve();
    }
    function onConnect() { settle(); }
    function onError(error: Error) { settle(new Error(error.message || 'Could not connect to the server.')); }
    function onDisconnect() { settle(new Error('The connection closed before the server responded.')); }
    socket.once('connect', onConnect);
    socket.once('connect_error', onError);
    socket.once('disconnect', onDisconnect);
    socket.connect();
  });
}

export async function requestRoom(
  socket: LobbySocket,
  code?: string,
): Promise<Result<Lobby>> {
  const result = code === undefined
    ? await socket.timeout(requestTimeoutMs).emitWithAck('room:create')
    : await socket.timeout(requestTimeoutMs).emitWithAck('room:join', { code });
  return result;
}

export { requestTimeoutMs as duelRequestTimeout };

export async function leaveRoom(socket: LobbySocket, roomId: string): Promise<Result<null>> {
  return socket.timeout(requestTimeoutMs).emitWithAck('room:leave', { roomId });
}

export { guestSessionKey };
