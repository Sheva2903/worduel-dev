import type { ActiveMatch, Lobby, MatchResult } from './index.js';

export const mockPlayerId = '00000000-0000-4000-8000-000000000001';
export const mockLobby: Lobby = {
  phase: 'lobby', roomId: '00000000-0000-4000-8000-000000000010', code: 'DEMO42', version: 1,
  players: [
    { id: mockPlayerId, nickname: 'Player', role: 'host', connected: true, ready: false },
    { id: '00000000-0000-4000-8000-000000000002', nickname: 'Demo friend', role: 'guest', connected: true, ready: true },
  ],
};

export const mockActive: ActiveMatch = {
  phase: 'active', roomId: mockLobby.roomId, matchId: '00000000-0000-4000-8000-000000000020', version: 3,
  serverTime: '2026-01-01T12:00:10Z', deadline: '2026-01-01T12:05:00Z',
  guesses: [{ word: 'CRANE', marks: ['absent', 'absent', 'present', 'absent', 'correct'] }],
  opponent: { nickname: 'Demo friend', connected: true, feedback: [['absent', 'present', 'absent', 'absent', 'correct']] },
};

export const mockResult: MatchResult = {
  phase: 'completed', roomId: mockActive.roomId, matchId: mockActive.matchId, version: 4,
  completedAt: '2026-01-01T12:00:30Z', reason: 'solved', outcome: 'win',
  answer: 'APPLE',
  guesses: [
    { word: 'CRANE', marks: ['absent', 'absent', 'present', 'absent', 'correct'] },
    { word: 'APPLE', marks: ['correct', 'correct', 'correct', 'correct', 'correct'] },
  ],
  winner: { nickname: 'Player', guessesCount: 2, solved: true },
  opponent: { nickname: 'Demo friend', guessesCount: 1, solved: false },
};
