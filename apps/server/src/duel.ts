import { randomInt, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { answers, dictionaryVersion, validWords } from '@worduel/shared/dictionary';
import { checkGuess, compareBestGuesses, DUEL_DURATION_MS, evaluateGuess, MAX_ATTEMPTS } from '@worduel/shared/game';
import type { ActiveMatch, ClosedLobby, ErrorCode, Guess, GuessResult, Lobby, MatchResult, Snapshot } from '@worduel/shared';
import { withTransaction } from './db.js';

export class CommandError extends Error {
  constructor(readonly code: ErrorCode, message: string) { super(message); }
}

export type Actor = { playerId: string; isCurrent: () => boolean };
type Room = {
  id: string; code: string; status: 'waiting' | 'active' | 'completed' | 'closed'; version: number; empty_since: Date | null;
};
type Participant = { guest_id: string; nickname: string; seat: number };
type MatchParticipant = Participant & { result_left_at: Date | null };
type Seat = Participant & { ready: boolean; disconnected_at: Date | null };
type Match = {
  id: string; target: string; deadline_at: Date; finished_at: Date | null;
  outcome: MatchResult['reason'] | null; winner_id: string | null;
};
type StoredGuess = { guest_id: string; word: string; feedback: Guess['marks'] };
export type Update = { playerId: string; snapshot: Snapshot };
type Change<T> = { data: T; updates: Update[] };
export type RoomWork = { updates: Update[]; next: number | null };
type Ending = { at: number; reason: 'deadline' | 'forfeit' | 'abandoned'; winner: string | null };
const graceMs = 30_000;
const emptyRoomMs = 30 * 60_000;
export const resultRetentionMs = 30_000;
const graceEnds = (seat: Seat) => seat.disconnected_at === null ? Infinity : seat.disconnected_at.getTime() + graceMs;

function matchEnding(match: Match, seats: Seat[]): Ending {
  const [host, guest] = seats;
  const hostEnd = graceEnds(host);
  const guestEnd = graceEnds(guest);
  const firstEnd = Math.min(hostEnd, guestEnd);
  const overlap = host.disconnected_at !== null && guest.disconnected_at !== null &&
    firstEnd > Math.max(host.disconnected_at.getTime(), guest.disconnected_at.getTime());
  const graceEnd = overlap ? Math.max(hostEnd, guestEnd) : firstEnd;
  const deadline = match.deadline_at.getTime();
  if (deadline <= graceEnd) return { at: deadline, reason: 'deadline', winner: null };
  if (overlap) return { at: graceEnd, reason: 'abandoned', winner: null };
  return { at: graceEnd, reason: 'forfeit', winner: hostEnd < guestEnd ? guest.guest_id : host.guest_id };
}

export function createDuelService(pool: Pool, connected: (id: string) => boolean, now = Date.now,
  pickTarget = () => answers[randomInt(answers.length)]) {
  async function getRoom(client: PoolClient, by: 'id' | 'code', value: string): Promise<Room> {
    const { rows: [room] } = await client.query<Room>(`SELECT id, code, status, version, empty_since FROM rooms WHERE ${by} = $1 FOR UPDATE`, [value]);
    if (!room) throw new CommandError('NOT_FOUND', 'Room not found.');
    return room;
  }

  async function seatsIn(client: PoolClient, roomId: string) {
    return (await client.query<Seat>(`SELECT guest_id, nickname, seat, ready, disconnected_at FROM room_seats
      JOIN guests ON guests.id = guest_id WHERE room_id = $1 ORDER BY seat`, [roomId])).rows;
  }

  async function matchIn(client: PoolClient, roomId: string) {
    const { rows: [match] } = await client.query<Match>(`SELECT id, target, deadline_at, finished_at, outcome, winner_id
      FROM matches WHERE room_id = $1`, [roomId]);
    if (!match) throw new CommandError('NOT_FOUND', 'Match not found.');
    const participants = (await client.query<MatchParticipant>(`SELECT guest_id, seat, nickname, result_left_at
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

  async function syncCompletedRoom(client: PoolClient, room: Room, match: Match, participants: MatchParticipant[], at: number) {
    if (room.status !== 'completed' || !match.finished_at) return null;
    const expiresAt = match.finished_at.getTime() + resultRetentionMs;
    if (at < expiresAt && participants.some(({ result_left_at }) => result_left_at === null)) return expiresAt;
    // Closing the room does not change or invalidate its published result.
    await client.query("UPDATE rooms SET status = 'closed' WHERE id = $1", [room.id]);
    room.status = 'closed';
    return null;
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

  async function finishEnding(client: PoolClient, room: Room, match: Match, participants: Participant[], ending: Ending) {
    const guesses = await guessesIn(client, match.id);
    const winner = ending.reason === 'deadline' ? bestPlayer(guesses, participants[0], participants[1]) : ending.winner;
    await finish(client, room, match, ending.reason, winner, new Date(ending.at));
    return updatesFor(participants, (id) => matchView(room, match, participants, guesses, id));
  }

  function lobbyOf(room: Room, seats: Seat[]): Lobby {
    return { phase: 'lobby', roomId: room.id, code: room.code, version: room.version, players: seats.map((seat) => ({
      id: seat.guest_id, nickname: seat.nickname, ready: seat.ready, connected: seat.disconnected_at === null && connected(seat.guest_id),
      role: seat.seat === 1 ? 'host' : 'guest',
    })) };
  }

  function matchView(room: Room, match: Match, participants: Participant[], guesses: StoredGuess[], playerId: string, seats: Seat[] = []): ActiveMatch | MatchResult {
    const base = { roomId: room.id, matchId: match.id, version: room.version };
    const opponent = participants.find((seat) => seat.guest_id !== playerId)!;
    if (match.finished_at && match.outcome) {
      const ownBoard = boardFor(guesses, playerId);
      const opponentBoard = boardFor(guesses, opponent.guest_id);
      const winnerParticipant = match.winner_id ? participants.find((seat) => seat.guest_id === match.winner_id) : undefined;
      const winnerBoard = winnerParticipant ? boardFor(guesses, winnerParticipant.guest_id) : undefined;
      return {
        ...base,
        phase: 'completed',
        completedAt: match.finished_at.toISOString(),
        reason: match.outcome,
        outcome: match.outcome === 'abandoned' ? 'no_winner'
          : match.winner_id === null ? 'draw' : match.winner_id === playerId ? 'win' : 'loss',
        answer: match.target,
        guesses: ownBoard,
        ...(winnerParticipant && winnerBoard ? {
          winner: {
            nickname: winnerParticipant.nickname,
            guessesCount: winnerBoard.length,
            solved: match.outcome === 'solved',
          },
        } : {}),
        opponent: {
          nickname: opponent.nickname,
          guessesCount: opponentBoard.length,
          solved: match.outcome === 'solved' && match.winner_id === opponent.guest_id,
        },
      };
    }
    return { ...base, phase: 'active', serverTime: new Date(now()).toISOString(), deadline: match.deadline_at.toISOString(),
      guesses: boardFor(guesses, playerId), opponent: { nickname: opponent.nickname,
        connected: seats.some((seat) => seat.guest_id === opponent.guest_id && seat.disconnected_at === null),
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

  function requirePresent(seat: Seat, at: number) {
    if (seat.disconnected_at === null) return;
    if (graceEnds(seat) <= at) throw new CommandError('RECONNECT_EXPIRED', 'Your reconnect window expired.');
    throw new CommandError('UNAVAILABLE', 'Still restoring your connection. Try again.');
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
          ON CONFLICT (code) DO NOTHING RETURNING id, code, status, version, empty_since`, [id, code]);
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
      const host = seats.find(({ seat }) => seat === 1);
      if (!host) throw new CommandError('NOT_FOUND', 'Room not found.');
      if (graceEnds(host) <= now()) throw new CommandError('NOT_FOUND', 'The host’s reconnect window expired.');
      await addSeat(client, room.id, actor.playerId, 2);
      await bump(client, room);
      const joined = await seatsIn(client, room.id);
      const data = lobbyOf(room, joined);
      return { data, updates: updatesFor(joined, () => data) };
    });
  }

  async function startMatch(client: PoolClient, room: Room, seats: Seat[]): Promise<(id: string) => ActiveMatch> {
    const startedAt = now();
    const match: Match = { id: randomUUID(), target: pickTarget(), deadline_at: new Date(startedAt + DUEL_DURATION_MS),
      finished_at: null, outcome: null, winner_id: null };
    await client.query(`INSERT INTO matches(id, room_id, target, dictionary_version, started_at, deadline_at)
      VALUES ($1, $2, $3, $4, $5, $6)`, [match.id, room.id, match.target, dictionaryVersion, new Date(startedAt), match.deadline_at]);
    await client.query(`INSERT INTO match_participants(match_id, guest_id, seat, nickname)
      SELECT $1, guest_id, seat, nickname FROM room_seats JOIN guests ON guests.id = guest_id WHERE room_id = $2`,
    [match.id, room.id]);
    await bump(client, room, 'active');
    return (id: string) => matchView(room, match, seats, [], id, seats) as ActiveMatch;
  }

  function readyToStart(seats: Seat[]) {
    return seats.length === 2 && seats.every((seat) => seat.ready && seat.disconnected_at === null && connected(seat.guest_id));
  }

  function setReady(actor: Actor, roomId: string, ready: boolean): Promise<Change<Lobby | ActiveMatch>> {
    return withTransaction(pool, async (client) => {
      const room = await getRoom(client, 'id', roomId);
      if (room.status !== 'waiting') throw new CommandError('INVALID_STATE', 'Ready can only change in the lobby.');
      const seats = await seatsIn(client, room.id);
      const member = requireMember(seats, actor.playerId);
      requireCurrent(actor);
      requirePresent(member, now());
      if (seats.length !== 2) throw new CommandError('INVALID_STATE', 'Wait for another player to join.');
      member.ready = ready;
      await client.query('UPDATE room_seats SET ready = $3 WHERE room_id = $1 AND guest_id = $2', [room.id, actor.playerId, ready]);
      requireCurrent(actor);
      if (!readyToStart(seats)) {
        await bump(client, room);
        const data = lobbyOf(room, seats);
        return { data, updates: updatesFor(seats, () => data) };
      }
      const view = await startMatch(client, room, seats);
      return { data: view(actor.playerId), updates: updatesFor(seats, view) };
    });
  }

  async function removeLobbySeat(client: PoolClient, room: Room, seats: Seat[], member: Seat, disconnected = false) {
    const others = seats.filter((seat) => seat !== member);
    const closed = (reason: ClosedLobby['reason']): ClosedLobby => ({
      phase: 'closed', reason, roomId: room.id, version: room.version,
    });
    if (member.seat === 1) {
      await client.query('DELETE FROM room_seats WHERE room_id = $1', [room.id]);
      await bump(client, room, 'closed');
      seats.length = 0;
      return updatesFor(disconnected ? [member, ...others] : others, () => closed(disconnected ? 'host_disconnected' : 'host_left'));
    }
    await client.query('DELETE FROM room_seats WHERE room_id = $1 AND seat = 2', [room.id]);
    await client.query('UPDATE room_seats SET ready = false WHERE room_id = $1', [room.id]);
    seats.splice(seats.indexOf(member), 1);
    others.forEach((seat) => { seat.ready = false; });
    await bump(client, room);
    const updates = updatesFor(others, () => lobbyOf(room, others));
    if (disconnected) updates.push({ playerId: member.guest_id, snapshot: closed('guest_disconnected') });
    return updates;
  }

  function leaveRoom(actor: Actor, roomId: string): Promise<Change<null>> {
    return withTransaction(pool, async (client) => {
      const room = await getRoom(client, 'id', roomId);
      if (room.status === 'completed' || room.status === 'closed') {
        const { match, participants } = await matchIn(client, room.id);
        const member = requireMember(participants, actor.playerId);
        requireCurrent(actor);
        const at = now();
        const next = await syncCompletedRoom(client, room, match, participants, at);
        if (next !== null && member.result_left_at === null) {
          member.result_left_at = new Date(at);
          await client.query('UPDATE match_participants SET result_left_at = $3 WHERE match_id = $1 AND guest_id = $2',
            [match.id, actor.playerId, member.result_left_at]);
          await syncCompletedRoom(client, room, match, participants, at);
        }
        return { data: null, updates: [] };
      }
      if (room.status !== 'waiting') throw new CommandError('INVALID_STATE', 'You can only leave a lobby or a completed result.');
      const seats = await seatsIn(client, room.id);
      const member = requireMember(seats, actor.playerId);
      requireCurrent(actor);
      requirePresent(member, now());
      return { data: null, updates: await removeLobbySeat(client, room, seats, member) };
    });
  }

  type Presence = { playerId: string; disconnected: boolean; at: number };

  async function syncRoom(client: PoolClient, room: Room, at: number, presence?: Presence, recovering = false): Promise<RoomWork> {
    if (room.status === 'closed') return { updates: [], next: null };
    if (room.status === 'completed') {
      const { match, participants } = await matchIn(client, room.id);
      return { updates: [], next: await syncCompletedRoom(client, room, match, participants, at) };
    }
    const seats = await seatsIn(client, room.id);
    const active = room.status === 'active' ? await matchIn(client, room.id) : null;
    if (!active && seats.length === 0) {
      // Normal room creation seats its host atomically, so only orphaned rooms need this clock.
      if (!room.empty_since) {
        room.empty_since = new Date(at);
        await client.query('UPDATE rooms SET empty_since = $2 WHERE id = $1', [room.id, room.empty_since]);
      }
      const expiresAt = room.empty_since.getTime() + emptyRoomMs;
      if (expiresAt > at) return { updates: [], next: expiresAt };
      await bump(client, room, 'closed');
      return { updates: [], next: null };
    }
    if (room.empty_since) await client.query('UPDATE rooms SET empty_since = NULL WHERE id = $1', [room.id]);
    if (active) {
      const ending = matchEnding(active.match, seats);
      if (ending.at <= at) {
        const updates = await finishEnding(client, room, active.match, active.participants, ending);
        return { updates, next: await syncCompletedRoom(client, room, active.match, active.participants, at) };
      }
    }

    let updates: Update[] = [];
    if (!active) {
      const expired = seats.find((seat) => graceEnds(seat) <= at);
      if (expired) updates = await removeLobbySeat(client, room, seats, expired, true);
      if (!seats.length) return { updates, next: null };
    }

    let changed = false;
    if (recovering) {
      const disconnectedAt = new Date(at);
      const { rowCount } = await client.query(
        'UPDATE room_seats SET disconnected_at = $2 WHERE room_id = $1 AND disconnected_at IS NULL', [room.id, disconnectedAt],
      );
      changed = !!rowCount;
      for (const seat of seats) seat.disconnected_at ??= disconnectedAt;
    } else if (presence) {
      const seat = seats.find(({ guest_id }) => guest_id === presence.playerId);
      if (seat && graceEnds(seat) > at && (seat.disconnected_at === null) === presence.disconnected) {
        seat.disconnected_at = presence.disconnected ? new Date(at) : null;
        await client.query('UPDATE room_seats SET disconnected_at = $3 WHERE room_id = $1 AND guest_id = $2',
          [room.id, presence.playerId, seat.disconnected_at]);
        changed = true;
      }
    }

    if (active) {
      const ending = matchEnding(active.match, seats);
      if (ending.at <= at) {
        // A timely reconnection can resolve an earlier expired grace period.
        const updates = await finishEnding(client, room, active.match, active.participants, { ...ending, at });
        return { updates, next: await syncCompletedRoom(client, room, active.match, active.participants, at) };
      }
      if (changed) {
        await bump(client, room);
        const present = seats.filter((seat) => seat.disconnected_at === null);
        if (present.length) {
          const guesses = await guessesIn(client, active.match.id);
          updates = updatesFor(present, (id) => matchView(room, active.match, active.participants, guesses, id, seats));
        }
      }
      return { updates, next: ending.at };
    }

    if (changed && readyToStart(seats)) {
      const view = await startMatch(client, room, seats);
      const started = updatesFor(seats, view);
      return { updates: [...updates, ...started], next: Date.parse(view(seats[0].guest_id).deadline) };
    }
    if (changed) {
      await bump(client, room);
      updates.push(...updatesFor(seats, () => lobbyOf(room, seats)));
    }
    const next = Math.min(...seats.map(graceEnds));
    return { updates, next: Number.isFinite(next) ? next : null };
  }

  function reconcileRoom(roomId: string, recoveryTime?: number) {
    return withTransaction(pool, async (client) => {
      const room = await getRoom(client, 'id', roomId);
      return syncRoom(client, room, recoveryTime ?? now(), undefined, recoveryTime !== undefined);
    });
  }

  async function changePresence(presence: Presence) {
    return withTransaction(pool, async (client) => {
      const { rows: [seat] } = await client.query<{ room_id: string }>('SELECT room_id FROM room_seats WHERE guest_id = $1', [presence.playerId]);
      if (!seat) return null;
      const room = await getRoom(client, 'id', seat.room_id);
      return { roomId: room.id, ...await syncRoom(client, room, presence.at, presence) };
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
      const seats = await seatsIn(client, room.id);
      const guesses = await guessesIn(client, matchId);
      const own = boardFor(guesses, actor.playerId);
      const acceptedAt = now();
      requireCurrent(actor);
      requirePresent(requireMember(seats, actor.playerId), acceptedAt);
      if (matchEnding(match, seats).at <= acceptedAt) throw new CommandError('MATCH_ENDED', 'The match has ended.');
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
      const view = (id: string) => matchView(room, match, participants, guesses, id, seats);
      const data = { guess, state: view(actor.playerId) };
      await client.query(`INSERT INTO submissions(match_id, guest_id, submission_id, word, feedback, attempt, accepted_at, acknowledgement)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [matchId, actor.playerId, submissionId, word, JSON.stringify(guess.marks),
        own.length + 1, new Date(acceptedAt), JSON.stringify(data)]);
      return { data, updates: updatesFor(match.finished_at ? participants : seats.filter((seat) => seat.disconnected_at === null), view) };
    });
  }

  function getState(actor: Actor, lookup: { roomId: string } | { matchId: string }): Promise<Change<Snapshot>> {
    return withTransaction(pool, async (client) => {
      const room = 'roomId' in lookup ? await getRoom(client, 'id', lookup.roomId) : await roomOfMatch(client, lookup.matchId);
      requireCurrent(actor);
      if (room.status === 'waiting') {
        const seats = await seatsIn(client, room.id);
        requirePresent(requireMember(seats, actor.playerId), now());
        return { data: lobbyOf(room, seats), updates: [] };
      }
      const { match, participants } = await matchIn(client, room.id);
      requireMember(participants, actor.playerId);
      if (match.finished_at) {
        await syncCompletedRoom(client, room, match, participants, now());
        const guesses = await guessesIn(client, match.id);
        return { data: matchView(room, match, participants, guesses, actor.playerId), updates: [] };
      }
      const seats = await seatsIn(client, room.id);
      const at = now();
      const ending = matchEnding(match, seats);
      if (ending.at <= at) {
        const updates = await finishEnding(client, room, match, participants, ending);
        await syncCompletedRoom(client, room, match, participants, at);
        const ownSnapshot = updates.find((update) => update.playerId === actor.playerId)?.snapshot;
        return { data: ownSnapshot ?? matchView(room, match, participants, await guessesIn(client, match.id), actor.playerId), updates };
      }
      requirePresent(requireMember(seats, actor.playerId), at);
      const guesses = await guessesIn(client, match.id);
      return { data: matchView(room, match, participants, guesses, actor.playerId, seats), updates: [] };
    });
  }

  return { createRoom, joinRoom, setReady, leaveRoom, submitGuess, getState, reconcileRoom, changePresence };
}

function boardFor(guesses: StoredGuess[], playerId: string): Guess[] {
  return guesses.filter((guess) => guess.guest_id === playerId).map(({ word, feedback }) => ({ word, marks: feedback }));
}
