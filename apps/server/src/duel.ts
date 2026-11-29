import { randomInt, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { answers, dictionaryVersion, validWords } from '@worduel/shared/dictionary';
import { checkGuess, compareBestGuesses, DUEL_DURATION_MS, evaluateGuess, MAX_ATTEMPTS } from '@worduel/shared/game';
import type { ActiveMatch, ErrorCode, Guess, GuessResult, Lobby, MatchResult, Snapshot } from '@worduel/shared';
import { withTransaction } from './db.js';

export class CommandError extends Error {
  constructor(readonly code: ErrorCode, message: string) { super(message); }
}

export type Actor = { playerId: string; isCurrent: () => boolean };
type Room = { id: string; code: string; status: 'waiting' | 'active' | 'completed' | 'closed'; version: number };
type Seat = { guest_id: string; nickname: string; seat: number; ready: boolean };
type Participant = Omit<Seat, 'ready'>;
type Match = {
  id: string; target: string; deadline_at: Date; finished_at: Date | null;
  outcome: MatchResult['reason'] | null; winner_id: string | null;
};
type StoredGuess = { guest_id: string; word: string; feedback: Guess['marks'] };
type Update = { playerId: string; snapshot: Snapshot };
type Change<T> = { data: T; updates: Update[] };

export function createDuelService(pool: Pool, connected: (id: string) => boolean, now = Date.now,
  pickTarget = () => answers[randomInt(answers.length)]) {
  async function getRoom(client: PoolClient, by: 'id' | 'code', value: string): Promise<Room> {
    const { rows: [room] } = await client.query<Room>(`SELECT id, code, status, version FROM rooms WHERE ${by} = $1 FOR UPDATE`, [value]);
    if (!room) throw new CommandError('NOT_FOUND', 'Room not found.');
    return room;
  }

  async function seatsIn(client: PoolClient, roomId: string) {
    return (await client.query<Seat>(`SELECT guest_id, nickname, seat, ready FROM room_seats
      JOIN guests ON guests.id = guest_id WHERE room_id = $1 ORDER BY seat`, [roomId])).rows;
  }

  async function matchIn(client: PoolClient, roomId: string) {
    const { rows: [match] } = await client.query<Match>(`SELECT id, target, deadline_at, finished_at, outcome, winner_id
      FROM matches WHERE room_id = $1`, [roomId]);
    if (!match) throw new CommandError('NOT_FOUND', 'Match not found.');
    const participants = (await client.query<Participant>(`SELECT guest_id, seat, nickname
      FROM match_participants WHERE match_id = $1 ORDER BY seat`, [match.id])).rows;
    return { match, participants };
  }

  async function guessesIn(client: PoolClient, matchId: string) {
    return (await client.query<StoredGuess>(`SELECT guest_id, word, feedback FROM submissions WHERE match_id = $1
      ORDER BY attempt`, [matchId])).rows;
  }

  async function roomOfMatch(client: PoolClient, matchId: string) {
    const { rows: [match] } = await client.query<{ room_id: string }>('SELECT room_id FROM matches WHERE id = $1', [matchId]);
    if (!match) throw new CommandError('NOT_FOUND', 'Match not found.');
    return getRoom(client, 'id', match.room_id);
  }

  async function bump(client: PoolClient, room: Room, status = room.status) {
    await client.query('UPDATE rooms SET status = $2, version = version + 1 WHERE id = $1', [room.id, status]);
    room.status = status;
    room.version++;
  }

  async function finish(client: PoolClient, room: Room, match: Match, outcome: MatchResult['reason'], winnerId: string | null, at: Date) {
    await client.query('UPDATE matches SET outcome = $2, winner_id = $3, finished_at = $4 WHERE id = $1',
      [match.id, outcome, winnerId, at]);
    await client.query('DELETE FROM room_seats WHERE room_id = $1', [room.id]);
    await bump(client, room, 'completed');
    Object.assign(match, { outcome, winner_id: winnerId, finished_at: at });
  }

  function bestPlayer(guesses: StoredGuess[], first: Participant, second: Participant): string | null {
    const score = compareBestGuesses(boardFor(guesses, first.guest_id), boardFor(guesses, second.guest_id));
    return score > 0 ? first.guest_id : score < 0 ? second.guest_id : null;
  }

  function lobbyOf(room: Room, seats: Seat[]): Lobby {
    return { phase: 'lobby', roomId: room.id, code: room.code, version: room.version, players: seats.map((seat) => ({
      id: seat.guest_id, nickname: seat.nickname, ready: seat.ready, connected: connected(seat.guest_id),
      role: seat.seat === 1 ? 'host' : 'guest',
    })) };
  }

  function matchView(room: Room, match: Match, participants: Participant[], guesses: StoredGuess[], playerId: string): ActiveMatch | MatchResult {
    const base = { roomId: room.id, matchId: match.id, version: room.version };
    if (match.finished_at && match.outcome) return { ...base, phase: 'completed', completedAt: match.finished_at.toISOString(),
      reason: match.outcome, outcome: match.winner_id === null ? 'draw' : match.winner_id === playerId ? 'win' : 'loss' };
    const opponent = participants.find((seat) => seat.guest_id !== playerId)!;
    return { ...base, phase: 'active', serverTime: new Date(now()).toISOString(), deadline: match.deadline_at.toISOString(),
      guesses: boardFor(guesses, playerId), opponent: { nickname: opponent.nickname, connected: connected(opponent.guest_id),
        feedback: boardFor(guesses, opponent.guest_id).map(({ marks }) => marks) } };
  }

  function updatesFor(members: Participant[], view: (id: string) => Snapshot): Update[] {
    return members.map(({ guest_id }) => ({ playerId: guest_id, snapshot: view(guest_id) }));
  }

  function requireMember<T extends { guest_id: string }>(members: T[], id: string): T {
    const member = members.find((seat) => seat.guest_id === id);
    if (!member) throw new CommandError('FORBIDDEN', 'You are not a participant.');
    return member;
  }

  function requireCurrent(actor: Actor) {
    if (!actor.isCurrent()) throw new CommandError('UNAUTHORIZED', 'This connection was replaced or disconnected.');
  }

  async function addSeat(client: PoolClient, roomId: string, playerId: string, seat: number) {
    const inserted = await client.query(`INSERT INTO room_seats(room_id, guest_id, seat) VALUES ($1, $2, $3)
      ON CONFLICT (guest_id) DO NOTHING`, [roomId, playerId, seat]);
    if (!inserted.rowCount) throw new CommandError('ALREADY_IN_MATCH', 'Leave your current room first.');
  }

  function createRoom(actor: Actor): Promise<Change<Lobby>> {
    return withTransaction(pool, async (client) => {
      const id = randomUUID();
      for (let attempt = 0; attempt < 5; attempt++) {
        requireCurrent(actor);
        const code = randomInt(36 ** 6).toString(36).toUpperCase().padStart(6, '0');
        const { rows: [room] } = await client.query<Room>(`INSERT INTO rooms(id, code, status) VALUES ($1, $2, 'waiting')
          ON CONFLICT (code) DO NOTHING RETURNING id, code, status, version`, [id, code]);
        if (!room) continue;
        await addSeat(client, id, actor.playerId, 1);
        return { data: lobbyOf(room, await seatsIn(client, id)), updates: [] };
      }
      throw new CommandError('UNAVAILABLE', 'Could not allocate a room code. Try again.');
    });
  }

  function joinRoom(actor: Actor, code: string): Promise<Change<Lobby>> {
    return withTransaction(pool, async (client) => {
      const room = await getRoom(client, 'code', code);
      const seats = await seatsIn(client, room.id);
      requireCurrent(actor);
      if (room.status === 'closed' || room.status === 'completed') throw new CommandError('NOT_FOUND', 'Room not found.');
      if (room.status === 'active' || seats.length >= 2) throw new CommandError('ROOM_FULL', 'This room is full.');
      await addSeat(client, room.id, actor.playerId, 2);
      await bump(client, room);
      const joined = await seatsIn(client, room.id);
      const data = lobbyOf(room, joined);
      return { data, updates: updatesFor(joined, () => data) };
    });
  }

  function setReady(actor: Actor, roomId: string, ready: boolean): Promise<Change<Lobby | ActiveMatch>> {
    return withTransaction(pool, async (client) => {
      const room = await getRoom(client, 'id', roomId);
      if (room.status !== 'waiting') throw new CommandError('INVALID_STATE', 'Ready can only change in the lobby.');
      const seats = await seatsIn(client, room.id);
      const member = requireMember(seats, actor.playerId);
      requireCurrent(actor);
      if (seats.length !== 2) throw new CommandError('INVALID_STATE', 'Wait for another player to join.');
      member.ready = ready;
      await client.query('UPDATE room_seats SET ready = $3 WHERE room_id = $1 AND guest_id = $2', [room.id, actor.playerId, ready]);
      requireCurrent(actor);
      if (!seats.every((seat) => seat.ready && connected(seat.guest_id))) {
        await bump(client, room);
        const data = lobbyOf(room, seats);
        return { data, updates: updatesFor(seats, () => data) };
      }
      const match: Match = { id: randomUUID(), target: pickTarget(), deadline_at: new Date(now() + DUEL_DURATION_MS),
        finished_at: null, outcome: null, winner_id: null };
      await client.query(`INSERT INTO matches(id, room_id, target, dictionary_version, started_at, deadline_at)
        VALUES ($1, $2, $3, $4, $5, $6)`, [match.id, room.id, match.target, dictionaryVersion,
        new Date(match.deadline_at.getTime() - DUEL_DURATION_MS), match.deadline_at]);
      await client.query(`INSERT INTO match_participants(match_id, guest_id, seat, nickname)
        SELECT $1, guest_id, seat, nickname FROM room_seats JOIN guests ON guests.id = guest_id WHERE room_id = $2`,
      [match.id, room.id]);
      await bump(client, room, 'active');
      const view = (id: string) => matchView(room, match, seats, [], id) as ActiveMatch;
      return { data: view(actor.playerId), updates: updatesFor(seats, view) };
    });
  }

  function leaveRoom(actor: Actor, roomId: string): Promise<Change<null>> {
    return withTransaction(pool, async (client) => {
      const room = await getRoom(client, 'id', roomId);
      if (room.status === 'completed') {
        requireMember((await matchIn(client, room.id)).participants, actor.playerId);
        return { data: null, updates: [] };
      }
      if (room.status !== 'waiting') throw new CommandError('INVALID_STATE', 'You can only leave a lobby or a completed result.');
      const seats = await seatsIn(client, room.id);
      const member = requireMember(seats, actor.playerId);
      requireCurrent(actor);
      const remaining = seats.filter((seat) => seat.guest_id !== actor.playerId);
      if (member.seat === 1) {
        await client.query('DELETE FROM room_seats WHERE room_id = $1', [room.id]);
        await bump(client, room, 'closed');
        return { data: null, updates: updatesFor(remaining, () => ({ phase: 'closed', roomId, version: room.version, reason: 'host_left' })) };
      }
      await client.query('DELETE FROM room_seats WHERE room_id = $1 AND seat = 2', [room.id]);
      await client.query('UPDATE room_seats SET ready = false WHERE room_id = $1', [room.id]);
      remaining.forEach((seat) => { seat.ready = false; });
      await bump(client, room);
      return { data: null, updates: updatesFor(remaining, () => lobbyOf(room, remaining)) };
    });
  }

  function submitGuess(actor: Actor, matchId: string, submissionId: string, word: string): Promise<Change<GuessResult>> {
    return withTransaction(pool, async (client) => {
      const room = await roomOfMatch(client, matchId);
      const { match, participants } = await matchIn(client, room.id);
      requireMember(participants, actor.playerId);
      requireCurrent(actor);
      const { rows: [saved] } = await client.query<{ match_id: string; word: string; acknowledgement: GuessResult }>(
        'SELECT match_id, word, acknowledgement FROM submissions WHERE guest_id = $1 AND submission_id = $2',
        [actor.playerId, submissionId]);
      if (saved) {
        if (saved.word !== word || saved.match_id !== matchId) throw new CommandError('ID_CONFLICT', 'This submission ID was already used.');
        return { data: saved.acknowledgement, updates: [] };
      }
      if (match.finished_at) throw new CommandError('MATCH_ENDED', 'The match has ended.');
      const guesses = await guessesIn(client, matchId);
      const own = boardFor(guesses, actor.playerId);
      const acceptedAt = now();
      requireCurrent(actor);
      const failure = checkGuess(word, validWords, own.length, acceptedAt, match.deadline_at.getTime());
      if (failure) throw new CommandError(failure, {
        MATCH_ENDED: 'The deadline has passed.', NO_ATTEMPTS: 'You have used all six attempts.', INVALID_GUESS: 'Enter a five-letter dictionary word.',
      }[failure]);
      const guess = { word, marks: evaluateGuess(word, match.target) };
      guesses.push({ guest_id: actor.playerId, word, feedback: guess.marks });
      if (word === match.target) {
        await finish(client, room, match, 'solved', actor.playerId, new Date(acceptedAt));
      } else if (guesses.length === 2 * MAX_ATTEMPTS) {
        await finish(client, room, match, 'exhausted', bestPlayer(guesses, participants[0], participants[1]), new Date(acceptedAt));
      } else {
        await bump(client, room);
      }
      const view = (id: string) => matchView(room, match, participants, guesses, id);
      const data = { guess, state: view(actor.playerId) };
      await client.query(`INSERT INTO submissions(match_id, guest_id, submission_id, word, feedback, attempt, accepted_at, acknowledgement)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [matchId, actor.playerId, submissionId, word, JSON.stringify(guess.marks),
        own.length + 1, new Date(acceptedAt), JSON.stringify(data)]);
      return { data, updates: updatesFor(participants, view) };
    });
  }

  function getState(actor: Actor, lookup: { roomId: string } | { matchId: string }): Promise<Change<Snapshot>> {
    return withTransaction(pool, async (client) => {
      const room = 'roomId' in lookup ? await getRoom(client, 'id', lookup.roomId) : await roomOfMatch(client, lookup.matchId);
      requireCurrent(actor);
      if (room.status === 'closed') throw new CommandError('NOT_FOUND', 'Room not found.');
      if (room.status === 'waiting') {
        const seats = await seatsIn(client, room.id);
        requireMember(seats, actor.playerId);
        return { data: lobbyOf(room, seats), updates: [] };
      }
      const { match, participants } = await matchIn(client, room.id);
      requireMember(participants, actor.playerId);
      const guesses = match.finished_at ? [] : await guessesIn(client, match.id);
      const view = (id: string) => matchView(room, match, participants, guesses, id);
      // shortcut: the client requests a snapshot at zero; a scheduler will also settle idle matches once recovery is implemented.
      if (!match.finished_at && now() >= match.deadline_at.getTime()) {
        await finish(client, room, match, 'deadline', bestPlayer(guesses, participants[0], participants[1]), match.deadline_at);
        return { data: view(actor.playerId), updates: updatesFor(participants, view) };
      }
      return { data: view(actor.playerId), updates: [] };
    });
  }

  return { createRoom, joinRoom, setReady, leaveRoom, submitGuess, getState };
}

function boardFor(guesses: StoredGuess[], playerId: string): Guess[] {
  return guesses.filter((guess) => guess.guest_id === playerId).map(({ word, feedback }) => ({ word, marks: feedback }));
}
