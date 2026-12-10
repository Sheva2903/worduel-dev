import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { on, once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { DUEL_DURATION_MS } from '@worduel/shared/game';
import { Pool } from 'pg';
import { io as connect } from 'socket.io-client';
import { createWorduelServer } from './src/server.ts';
import { testHistory } from './history-check.mjs';

const database = process.env.TEST_DATABASE_URL;
const startTime = Date.UTC(2025, 0, 1);
const target = 'APPLE';
const send = (socket, event, ...args) => socket.timeout(3000).emitWithAck(event, ...args);
const waitFor = (emitter, event) => once(emitter, event, { signal: AbortSignal.timeout(3000) });

function success(reply) {
  assert.equal(reply.ok, true, JSON.stringify(reply));
  return reply.data;
}

function failure(reply, code) {
  assert.equal(reply.ok, false, JSON.stringify(reply));
  assert.equal(reply.code, code);
}

async function stateUpdate(socket, predicate) {
  for await (const [state] of on(socket, 'state:update', { signal: AbortSignal.timeout(3000) })) {
    if (predicate(state)) return state;
  }
}

test('PostgreSQL-backed guest and duel APIs', {
  skip: !database && 'Set TEST_DATABASE_URL to run the PostgreSQL integration tests', timeout: 30000,
}, async (t) => {
  const schema = `worduel_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 3000 });
  const sockets = new Set();
  let now = startTime;
  let pool;
  let close;
  let url;

  async function start(migrate = false) {
    pool = new Pool({ connectionString: database, options: `-c search_path=${schema}`, connectionTimeoutMillis: 3000 });
    if (migrate) {
      const directory = new URL('./migrations/', import.meta.url);
      const files = (await readdir(directory)).filter((name) => /^\d+_[\w-]+\.sql$/.test(name)).sort();
      assert.ok(files.length, 'Expected SQL migrations');
      for (const file of files) await pool.query(await readFile(new URL(file, directory), 'utf8'));
    }
    const app = await createWorduelServer(pool, { now: () => now, pickTarget: () => target });
    close = app.close;
    app.server.listen(0, '127.0.0.1');
    await waitFor(app.server, 'listening');
    url = `http://127.0.0.1:${app.server.address().port}`;
  }

  async function stop() {
    try {
      await close?.();
    } finally {
      sockets.forEach((socket) => socket.disconnect());
      sockets.clear();
      close = undefined;
      const closingPool = pool;
      pool = undefined;
      await closingPool?.end();
    }
  }

  async function restart() {
    await stop();
    await start();
  }

  function guestRequest(method, nickname, credential) {
    const headers = { 'Content-Type': 'application/json' };
    if (credential) headers.Authorization = `Bearer ${credential}`;
    return fetch(`${url}${method === 'POST' ? '/guests' : '/guest'}`, {
      method, headers, body: JSON.stringify({ nickname }), signal: AbortSignal.timeout(3000),
    });
  }

  async function createGuest(nickname) {
    const response = await guestRequest('POST', nickname);
    assert.equal(response.status, 201);
    const session = await response.json();
    assert.equal(session.nickname, nickname.trim());
    assert.match(session.playerId, /^[\da-f-]{36}$/);
    assert.match(session.credential, /^[\w-]{43}$/);
    return session;
  }

  async function openSocket(credential, event = 'connect') {
    const socket = connect(url, { auth: { credential }, transports: ['websocket'], reconnection: false, autoConnect: false });
    sockets.add(socket);
    const result = waitFor(socket, event);
    socket.connect();
    const [payload] = await result;
    return { socket, payload };
  }

  async function pairLobby() {
    const [ada, bo] = await Promise.all([createGuest('Ada'), createGuest('Bo')]);
    const [{ socket: first }, { socket: second }] = await Promise.all([
      openSocket(ada.credential), openSocket(bo.credential),
    ]);
    const { roomId, code, players, phase } = success(await send(first, 'room:create'));
    assert.equal(phase, 'lobby');
    assert.match(code, /^[A-Z0-9]{6}$/);
    assert.deepEqual(players, [{ id: ada.playerId, nickname: 'Ada', role: 'host', connected: true, ready: false }]);
    const joined = success(await send(second, 'room:join', { code: ` ${code.toLowerCase()} ` }));
    assert.equal(joined.roomId, roomId);
    assert.deepEqual(joined.players.map(({ id, role }) => [id, role]), [[ada.playerId, 'host'], [bo.playerId, 'guest']]);
    return { ada, bo, first, second, roomId, code };
  }

  async function pair() {
    const { ada, bo, first, second, roomId } = await pairLobby();
    const ready = { roomId, ready: true };
    const [firstView, secondView, ...replies] = await Promise.all([
      stateUpdate(first, (state) => state.phase === 'active'), stateUpdate(second, (state) => state.phase === 'active'),
      send(first, 'room:ready', ready), send(second, 'room:ready', ready),
    ]);
    const states = replies.map(success);
    assert.deepEqual(states.map((state) => state.phase).sort(), ['active', 'lobby']);
    const { matchId, deadline } = firstView;
    assert.equal(states.find((state) => state.phase === 'active').matchId, matchId);
    assert.equal(secondView.matchId, matchId);
    assert.equal(deadline, new Date(now + DUEL_DURATION_MS).toISOString());
    assert.deepEqual((await pool.query('SELECT id FROM matches WHERE room_id = $1', [roomId])).rows, [{ id: matchId }]);
    return { ada, bo, first, second, roomId, matchId, deadline };
  }

  async function roomStatus(roomId) {
    const { rows: [room] } = await pool.query('SELECT status FROM rooms WHERE id = $1', [roomId]);
    return room.status;
  }

  async function waitForDisconnect(player, at) {
    const timeout = AbortSignal.timeout(2000);
    while (!timeout.aborted) {
      const { rows: [seat] } = await pool.query('SELECT disconnected_at FROM room_seats WHERE guest_id = $1', [player.playerId]);
      if (seat?.disconnected_at?.getTime() === at) return;
      await delay(10, undefined, { signal: timeout });
    }
    assert.fail('The server did not record the disconnect.');
  }

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await start(true);
    await testHistory(url, t);
    await t.test('guest HTTP issues and authenticates credentials; unauthorized sockets cannot connect', async () => {
      const health = await fetch(`${url}/health`, { signal: AbortSignal.timeout(3000) });
      assert.equal(health.status, 200);
      assert.deepEqual(await health.json(), { status: 'ok' });
      const invalid = await guestRequest('POST', '   ');
      assert.equal(invalid.status, 400);
      assert.equal((await invalid.json()).code, 'INVALID_NICKNAME');
      const guest = await createGuest('  Ada  ');
      const denied = await guestRequest('PATCH', 'Renamed');
      assert.equal(denied.status, 401);
      assert.equal((await denied.json()).code, 'UNAUTHORIZED');
      const renamed = await guestRequest('PATCH', ' Renamed ', guest.credential);
      assert.equal(renamed.status, 200);
      assert.deepEqual(await renamed.json(), { playerId: guest.playerId, nickname: 'Renamed' });
      for (const credential of [undefined, 'A'.repeat(43)]) {
        const { socket, payload: error } = await openSocket(credential, 'connect_error');
        assert.equal(socket.connected, false);
        assert.equal(error.data.code, 'UNAUTHORIZED');
      }
    });

    await t.test('concurrent Ready, redaction, replacement, deadline, and durable submission IDs', async () => {
      const { ada, first, second, roomId, matchId, deadline } = await pair();
      const outsider = await createGuest('Cy');
      const { socket: third } = await openSocket(outsider.credential);
      failure(await send(third, 'state:get', { roomId }), 'FORBIDDEN');
      failure(await send(third, 'state:get', { matchId }), 'FORBIDDEN');
      failure(await send(third, 'match:guess', { matchId, submissionId: randomUUID(), word: target }), 'FORBIDDEN');

      const guess = { matchId, submissionId: randomUUID(), word: 'CRANE' };
      failure(await send(first, 'match:guess', { ...guess, word: 'ZZZZZ' }), 'INVALID_GUESS');
      const [opponentView, reply] = await Promise.all([
        stateUpdate(second, (state) => state.phase === 'active' && state.opponent.feedback.length === 1),
        send(first, 'match:guess', guess),
      ]);
      const accepted = success(reply);
      const marks = ['absent', 'absent', 'present', 'absent', 'correct'];
      assert.deepEqual(accepted.guess, { word: guess.word, marks });
      assert.deepEqual(accepted.state.guesses, [accepted.guess]);
      assert.deepEqual(opponentView, {
        phase: 'active', roomId, matchId, version: accepted.state.version, deadline, serverTime: new Date(now).toISOString(),
        guesses: [], opponent: { nickname: 'Ada', connected: true, feedback: [marks] },
      });

      const [[reason], { socket: replacement }] = await Promise.all([
        waitFor(first, 'disconnect'), openSocket(ada.credential),
      ]);
      assert.equal(reason, 'io server disconnect');
      const resumed = success(await send(replacement, 'state:get', { matchId }));
      assert.deepEqual(resumed, accepted.state);
      assert.deepEqual(success(await send(replacement, 'match:guess', guess)), accepted);
      failure(await send(replacement, 'match:guess', { ...guess, word: target }), 'ID_CONFLICT');

      now = Date.parse(deadline) - 1;
      const repeat = success(await send(replacement, 'match:guess', { ...guess, submissionId: randomUUID() }));
      assert.deepEqual(repeat.state.guesses, [accepted.guess, accepted.guess]);
      now++;
      failure(await send(replacement, 'match:guess', { ...guess, submissionId: randomUUID() }), 'MATCH_ENDED');
      assert.deepEqual(success(await send(replacement, 'match:guess', guess)), accepted);
      failure(await send(replacement, 'match:guess', { ...guess, word: target }), 'ID_CONFLICT');

      await restart();
      const { rows: [savedResult] } = await pool.query('SELECT outcome, finished_at FROM matches WHERE id = $1', [matchId]);
      assert.equal(savedResult.outcome, 'deadline');
      assert.equal(savedResult.finished_at.toISOString(), deadline);
      assert.equal((await pool.query('SELECT 1 FROM room_seats WHERE room_id = $1', [roomId])).rowCount, 0);
      const { socket: reconnected } = await openSocket(ada.credential);
      assert.deepEqual(success(await send(reconnected, 'match:guess', guess)), accepted);
      failure(await send(reconnected, 'match:guess', { ...guess, word: target }), 'ID_CONFLICT');
      const result = success(await send(reconnected, 'state:get', { matchId }));
      assert.equal(result.phase, 'completed');
      assert.equal(result.reason, 'deadline');
      assert.equal(result.outcome, 'draw');
      assert.deepEqual(success(await send(reconnected, 'match:guess', guess)), accepted);
    });

    await t.test('a recovered deadline pushes a result without a state request and releases offline seats', async () => {
      now = startTime;
      const { ada, bo, roomId, matchId, deadline } = await pair();
      now = Date.parse(deadline) - 1000;
      await restart();
      const { socket: host } = await openSocket(ada.credential);
      const result = stateUpdate(host, (state) => state.phase === 'completed');
      now = Date.parse(deadline);
      const { version, ...completed } = await result;
      assert.ok(version > 4);
      assert.deepEqual(completed, {
        phase: 'completed',
        roomId,
        matchId,
        completedAt: deadline,
        reason: 'deadline',
        outcome: 'draw',
        answer: target,
        guesses: [],
        opponent: { nickname: 'Bo', guessesCount: 0, solved: false },
      });
      const { socket: guest } = await openSocket(bo.credential);
      assert.equal(success(await send(guest, 'room:create')).phase, 'lobby');
      assert.equal(success(await send(guest, 'state:get', { matchId })).phase, 'completed');
    });

    await t.test('each player has six attempts and exhaustion results in a deuce when neither solves', async () => {
      now = startTime;
      const { first, second, matchId } = await pair();
      const guess = (socket, word) => send(socket, 'match:guess', { matchId, submissionId: randomUUID(), word });
      for (let i = 0; i < 6; i++) assert.equal(success(await guess(first, 'CRANE')).state.phase, 'active');
      failure(await guess(first, 'CRANE'), 'NO_ATTEMPTS');
      for (let i = 0; i < 5; i++) assert.equal(success(await guess(second, 'ALLEY')).state.phase, 'active');
      const result = success(await guess(second, 'ALLEY')).state;
      assert.equal(result.phase, 'completed');
      assert.equal(result.reason, 'exhausted');
      assert.equal(result.outcome, 'draw');
      assert.equal(success(await send(first, 'state:get', { matchId })).outcome, 'draw');
    });

    await t.test('reconnect restores the board, and recorded grace survives restart before a forfeit', async () => {
      now = startTime;
      const { ada, bo, first, second, matchId } = await pair();
      const guess = { matchId, submissionId: randomUUID(), word: 'CRANE' };
      const accepted = success(await send(first, 'match:guess', guess)).guess;
      const away = stateUpdate(second, (state) => state.phase === 'active' && !state.opponent.connected);
      first.disconnect();
      const { version } = await away;
      now += 10_000;
      const back = stateUpdate(second, (state) => state.phase === 'active' && state.opponent.connected);
      const { socket: host } = await openSocket(ada.credential);
      assert.ok((await back).version > version);
      assert.deepEqual(success(await send(host, 'state:get', { matchId })).guesses, [accepted]);

      host.disconnect();
      await waitForDisconnect(ada, now);
      now += 5_000;
      await restart();
      const { socket: guest } = await openSocket(bo.credential);
      assert.equal(success(await send(guest, 'state:get', { matchId })).phase, 'active');
      now = startTime + 40_000;
      const result = success(await send(guest, 'state:get', { matchId }));
      assert.equal(result.reason, 'forfeit');
      assert.equal(result.outcome, 'win');
      assert.equal(result.completedAt, new Date(now).toISOString());
    });

    await t.test('staggered disconnects block expired players, then forfeit or finish without a winner', async () => {
      for (const returns of [true, false]) {
        now = startTime;
        const { ada, bo, first, second, matchId } = await pair();
        first.disconnect();
        await waitForDisconnect(ada, now);
        now += 10_000;
        second.disconnect();
        await waitForDisconnect(bo, now);
        now = startTime + 30_000;
        const { socket: host } = await openSocket(ada.credential);
        failure(await send(host, 'state:get', { matchId }), 'RECONNECT_EXPIRED');
        failure(await send(host, 'match:guess', { matchId, word: target, submissionId: randomUUID() }), 'RECONNECT_EXPIRED');
        now = startTime + (returns ? 35_000 : 40_000);
        const { socket: guest } = await openSocket(bo.credential);
        const result = success(await send(guest, 'state:get', { matchId }));
        assert.equal(result.reason, returns ? 'forfeit' : 'abandoned');
        assert.equal(result.outcome, returns ? 'win' : 'no_winner');
        assert.equal(result.completedAt, new Date(now).toISOString());
      }
    });

    await t.test('the match deadline wins a tie with grace expiry', async () => {
      now = startTime;
      const { ada, first, second, matchId, deadline } = await pair();
      now = Date.parse(deadline) - 30_000;
      first.disconnect();
      await waitForDisconnect(ada, now);
      now = Date.parse(deadline);
      const result = success(await send(second, 'state:get', { matchId }));
      assert.equal(result.reason, 'deadline');
      assert.equal(result.outcome, 'draw');
    });

    await t.test('lobby grace expiry frees a guest seat and closes a lobby whose host stays offline', async () => {
      now = startTime;
      const { ada, bo, first, second, roomId, code } = await pairLobby();
      second.disconnect();
      await waitForDisconnect(bo, now);
      now += 30_000;
      const emptySeat = stateUpdate(first, (state) => state.phase === 'lobby' && state.players.length === 1);
      const { socket: guest } = await openSocket(bo.credential);
      await emptySeat;
      assert.equal(success(await send(guest, 'room:join', { code })).players.length, 2);

      first.disconnect();
      await waitForDisconnect(ada, now);
      now += 30_000;
      const closure = stateUpdate(guest, (state) => state.phase === 'closed');
      const { socket: host } = await openSocket(ada.credential);
      failure(await send(host, 'state:get', { roomId }), 'NOT_FOUND');
      assert.equal((await closure).reason, 'host_disconnected');
      assert.equal(success(await send(guest, 'room:create')).phase, 'lobby');
    });

    await t.test('a Ready lobby starts only after both players reconnect after restart', async () => {
      now = startTime;
      const { ada, bo, first, second, roomId } = await pairLobby();
      assert.equal(success(await send(first, 'room:ready', { roomId, ready: true })).phase, 'lobby');
      first.disconnect();
      await waitForDisconnect(ada, now);
      assert.equal(success(await send(second, 'room:ready', { roomId, ready: true })).phase, 'lobby');
      now += 5000;
      await restart();
      const { socket: host } = await openSocket(ada.credential);
      const waiting = success(await send(host, 'state:get', { roomId }));
      assert.deepEqual(waiting.players.map(({ ready, connected }) => [ready, connected]), [[true, true], [true, false]]);
      const started = stateUpdate(host, (state) => state.phase === 'active');
      const { socket: guest } = await openSocket(bo.credential);
      assert.equal(success(await send(guest, 'state:get', { roomId })).matchId, (await started).matchId);
    });

    await t.test('only an empty waiting room expires; host departure still closes immediately', async () => {
      now = startTime;
      const orphanId = randomUUID();
      const orphanCode = 'EMPTY0';
      await pool.query("INSERT INTO rooms(id, code, status) VALUES ($1, $2, 'waiting')", [orphanId, orphanCode]);
      await restart();
      const { rows: [orphan] } = await pool.query('SELECT empty_since FROM rooms WHERE id = $1', [orphanId]);
      assert.equal(orphan.empty_since.getTime(), now);
      now += 30 * 60_000 - 1;
      await restart();
      assert.equal(await roomStatus(orphanId), 'waiting');
      now++;
      await restart();
      assert.equal(await roomStatus(orphanId), 'closed');

      const { first, second, roomId } = await pairLobby();
      failure(await send(second, 'room:join', { code: orphanCode }), 'NOT_FOUND');
      now += 31 * 60_000;
      success(await send(second, 'room:leave', { roomId }));
      const lobby = success(await send(first, 'state:get', { roomId }));
      assert.equal(await roomStatus(roomId), 'waiting');
      assert.equal(lobby.players.length, 1);
      success(await send(first, 'room:leave', { roomId }));
      assert.equal(await roomStatus(roomId), 'closed');
    });

    await t.test('two distinct result exits close the room without invalidating either result', async () => {
      now = startTime;
      const { ada, bo, first, second, roomId, matchId } = await pair();
      const guess = { matchId, submissionId: randomUUID(), word: target };
      const [secondResult, reply] = await Promise.all([
        stateUpdate(second, (state) => state.phase === 'completed'), send(first, 'match:guess', guess),
      ]);
      const accepted = success(reply);
      const { socket: outsider } = await openSocket((await createGuest('Cy')).credential);
      const closedUpdates = [];
      second.on('state:update', (state) => { if (state.phase === 'closed') closedUpdates.push(state); });
      assert.equal(await roomStatus(roomId), 'completed');
      assert.equal((await pool.query('SELECT 1 FROM room_seats WHERE room_id = $1', [roomId])).rowCount, 0);
      failure(await send(outsider, 'room:leave', { roomId }), 'FORBIDDEN');

      now++;
      success(await send(first, 'room:leave', { roomId }));
      now++;
      success(await send(first, 'room:leave', { roomId }));
      assert.equal(await roomStatus(roomId), 'completed');
      assert.deepEqual(success(await send(second, 'state:get', { roomId })), secondResult);
      const { rows: [departure] } = await pool.query('SELECT result_left_at FROM match_participants WHERE match_id = $1 AND guest_id = $2',
        [matchId, ada.playerId]);
      assert.equal(departure.result_left_at.getTime(), now - 1);

      success(await send(second, 'room:leave', { roomId }));
      success(await send(second, 'room:leave', { roomId }));
      assert.equal(await roomStatus(roomId), 'closed');
      assert.deepEqual(success(await send(second, 'state:get', { matchId })), secondResult);
      assert.deepEqual(success(await send(first, 'state:get', { roomId })), accepted.state);
      assert.deepEqual(success(await send(first, 'match:guess', guess)), accepted);
      failure(await send(outsider, 'state:get', { roomId }), 'FORBIDDEN');
      failure(await send(outsider, 'match:guess', guess), 'FORBIDDEN');
      assert.deepEqual(closedUpdates, []);

      for (const [participant, outcome, ownGuesses, opponentName] of [
        [ada, 'win', [{ word: target, marks: Array(5).fill('correct') }], 'Bo'],
        [bo, 'loss', [], 'Ada'],
      ]) {
        const history = await fetch(`${url}/history`, {
          headers: { Authorization: `Bearer ${participant.credential}` }, signal: AbortSignal.timeout(3000),
        });
        assert.equal(history.status, 200);
        assert.deepEqual(await history.json(), [{
          id: matchId,
          mode: 'duel',
          outcome,
          completedAt: secondResult.completedAt,
          answer: target,
          guesses: ownGuesses,
          winnerNickname: 'Ada',
          winnerGuesses: 1,
          solved: true,
          opponentNickname: opponentName,
        }]);
      }
    });

    await t.test('the recovered scheduler expires a completed room after 30 seconds without a state request', async () => {
      now = startTime;
      const { ada, first, roomId, matchId } = await pair();
      const guess = { matchId, submissionId: randomUUID(), word: target };
      const accepted = success(await send(first, 'match:guess', guess));
      success(await send(first, 'room:leave', { roomId }));
      now += 29_000;
      await restart();
      assert.equal(await roomStatus(roomId), 'completed');
      now += 1000;
      const timeout = AbortSignal.timeout(2000);
      while (await roomStatus(roomId) === 'completed') await delay(10, undefined, { signal: timeout });
      assert.equal(await roomStatus(roomId), 'closed');
      const { socket: host } = await openSocket(ada.credential);
      assert.deepEqual(success(await send(host, 'state:get', { matchId })), accepted.state);
      assert.deepEqual(success(await send(host, 'match:guess', guess)), accepted);
    });

    await t.test('simultaneous correct answers produce one winner and persist across restart', async () => {
      now = startTime;
      const { ada, bo, first, second, matchId } = await pair();
      const firstGuess = { matchId, word: target, submissionId: randomUUID() };
      const secondGuess = { ...firstGuess, submissionId: randomUUID() };
      const [firstResult, secondResult, firstReply, secondReply] = await Promise.all([
        stateUpdate(first, (state) => state.phase === 'completed'), stateUpdate(second, (state) => state.phase === 'completed'),
        send(first, 'match:guess', firstGuess), send(second, 'match:guess', secondGuess),
      ]);
      const firstWon = firstReply.ok;
      const winningReply = success(firstWon ? firstReply : secondReply);
      failure(firstWon ? secondReply : firstReply, 'MATCH_ENDED');
      assert.deepEqual(winningReply.guess, { word: target, marks: Array(5).fill('correct') });
      assert.deepEqual(winningReply.state, firstWon ? firstResult : secondResult);
      assert.equal(firstResult.reason, 'solved');
      assert.equal(secondResult.reason, 'solved');
      assert.equal(firstResult.outcome, firstWon ? 'win' : 'loss');
      assert.equal(secondResult.outcome, firstWon ? 'loss' : 'win');

      now += DUEL_DURATION_MS;
      await restart();
      const [{ socket: adaAgain }, { socket: boAgain }] = await Promise.all([
        openSocket(ada.credential), openSocket(bo.credential),
      ]);
      assert.deepEqual(success(await send(adaAgain, 'state:get', { matchId })), firstResult);
      assert.deepEqual(success(await send(boAgain, 'state:get', { matchId })), secondResult);
      const winner = firstWon ? adaAgain : boAgain;
      const winnerGuess = firstWon ? firstGuess : secondGuess;
      assert.deepEqual(success(await send(winner, 'match:guess', winnerGuess)), winningReply);
      failure(await send(winner, 'match:guess', { ...winnerGuess, word: 'CRANE' }), 'ID_CONFLICT');
    });
  } finally {
    try {
      await stop();
    } finally {
      try {
        await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      } finally {
        await admin.end();
      }
    }
  }
});
