export type { Guess, Mark } from './game.js';
import type { Guess, Mark } from './game.js';

export type LobbyPlayer = { id: string; nickname: string; connected: boolean; ready: boolean; role: 'host' | 'guest' };
type RoomState = { roomId: string; version: number };
export type Lobby = RoomState & { phase: 'lobby'; code: string; players: LobbyPlayer[]; notice?: string };
export type ClosedLobby = RoomState & { phase: 'closed'; reason: 'host_left' | 'host_disconnected' | 'guest_disconnected' };
export type ActiveMatch = RoomState & {
  phase: 'active'; matchId: string; serverTime: string; deadline: string;
  guesses: Guess[]; opponent: { nickname: string; connected: boolean; feedback: Mark[][] };
};
export type DuelPlayerSummary = {
  nickname: string;
  guessesCount: number;
  solved: boolean;
};
export type MatchResult = RoomState & {
  phase: 'completed'; matchId: string; completedAt: string; reason: 'solved' | 'exhausted' | 'deadline' | 'forfeit' | 'abandoned';
  outcome: 'win' | 'loss' | 'draw' | 'no_winner';
  answer: string;
  guesses: Guess[];
  winner?: DuelPlayerSummary;
  opponent: DuelPlayerSummary;
};
export type Snapshot = Lobby | ClosedLobby | ActiveMatch | MatchResult;
export type ErrorCode = 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND' | 'ROOM_FULL' | 'ALREADY_IN_MATCH' |
  'INVALID_INPUT' | 'INVALID_GUESS' | 'NO_ATTEMPTS' | 'INVALID_STATE' | 'MATCH_ENDED' | 'RECONNECT_EXPIRED' | 'ID_CONFLICT' | 'UNAVAILABLE';
export type Result<T> = { ok: true; data: T } | { ok: false; code: ErrorCode; message: string };
export type GuessResult = { guess: Guess; state: ActiveMatch | MatchResult };
export type Guest = { playerId: string; nickname: string };
export type GuestSession = Guest & { credential: string };
export type SoloResultInput = { outcome: 'win' | 'loss'; completedAt: string };
export type SoloResultReceipt = Pick<SoloResultInput, 'outcome'> & { gameId: string };
export type HistoryEntry = { id: string } & (
  | ({ mode: 'solo' } & SoloResultInput)
  | ({ mode: 'duel' } & Pick<MatchResult, 'outcome' | 'completedAt'> & {
      answer?: string;
      guesses?: Guess[];
      winnerNickname?: string;
      winnerGuesses?: number;
      solved?: boolean;
      opponentNickname?: string;
    })
);
export type Statistics = { gamesPlayed: number; wins: number; losses: number };

type Reply<T> = (result: Result<T>) => void;
export interface ClientToServerEvents {
  'room:create': (reply: Reply<Lobby>) => void;
  'room:join': (input: { code: string }, reply: Reply<Lobby>) => void;
  'room:ready': (input: { roomId: string; ready: boolean }, reply: Reply<Lobby | ActiveMatch>) => void;
  'room:leave': (input: { roomId: string }, reply: Reply<null>) => void;
  'match:guess': (input: { matchId: string; submissionId: string; word: string }, reply: Reply<GuessResult>) => void;
  'state:get': (input: { roomId: string; matchId?: never } | { matchId: string; roomId?: never }, reply: Reply<Snapshot>) => void;
}

export interface ServerToClientEvents {
  'state:update': (snapshot: Snapshot) => void;
}
