export type TileColor = 'green' | 'yellow' | 'gray';

export type LobbyPlayer = { id: string; nickname: string; ready: boolean };
export type Lobby = { code: string; players: LobbyPlayer[]; notice?: string };
export type LobbyResult = { ok: true; lobby: Lobby } | { ok: false; error: string };
export type ActionResult = { ok: true } | { ok: false; error: string };

export interface ClientToServerEvents {
  'room:create': (input: { nickname: string }, reply: (result: LobbyResult) => void) => void;
  'room:join': (input: { nickname: string; code: string }, reply: (result: LobbyResult) => void) => void;
  'room:ready': (input: { ready: boolean }, reply: (result: ActionResult) => void) => void;
}

export interface ServerToClientEvents {
  'room:update': (lobby: Lobby) => void;
}
