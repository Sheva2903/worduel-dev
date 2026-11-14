import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { io as connect } from 'socket.io-client';
import { createWorduelServer } from './src/server.ts';

const send = (socket, event, input) => socket.timeout(2000).emitWithAck(event, input);

test('two players share a lobby and disconnects clean up rooms', { timeout: 10000 }, async (t) => {
  const { server, io } = createWorduelServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const clients = [];
  t.after(async () => {
    clients.forEach((client) => client.disconnect());
    await new Promise((resolve) => io.close(resolve));
  });
  assert.deepEqual(await (await fetch(`${url}/health`)).json(), { status: 'ok' });
  clients.push(...Array.from({ length: 3 }, () => connect(url, { transports: ['websocket'], reconnection: false })));
  await Promise.all(clients.map((client) => once(client, 'connect')));
  const [first, second, third] = clients;

  assert.equal((await send(first, 'room:create', null)).ok, false);
  assert.equal((await send(third, 'room:ready', { ready: true })).ok, false);
  assert.equal((await send(first, 'room:create', { nickname: '' })).ok, false);
  assert.equal((await send(first, 'room:create', { nickname: 'a'.repeat(21) })).ok, false);
  const created = await send(first, 'room:create', { nickname: '  Ada  ' });
  assert.equal(created.ok, true);
  assert.match(created.lobby.code, /^[A-Z0-9]{6}$/);
  assert.equal(created.lobby.players[0].nickname, 'Ada');
  assert.equal((await send(first, 'room:create', { nickname: 'Ada' })).ok, false);
  assert.equal((await send(first, 'room:ready', { ready: true })).ok, false);
  assert.equal((await send(second, 'room:join', { nickname: 'Bo', code: '!' })).ok, false);
  const missingCode = created.lobby.code === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA';
  assert.equal((await send(second, 'room:join', { nickname: 'Bo', code: missingCode })).ok, false);

  const firstJoined = once(first, 'room:update');
  const secondJoined = once(second, 'room:update');
  const joined = await send(second, 'room:join', { nickname: 'Bo', code: created.lobby.code.toLowerCase() });
  assert.equal(joined.ok, true);
  assert.equal((await firstJoined)[0].players.length, 2);
  assert.deepEqual((await secondJoined)[0].players.map((p) => p.nickname), ['Ada', 'Bo']);
  assert.equal((await send(third, 'room:join', { nickname: 'Cy', code: created.lobby.code })).error, 'This room is full.');
  assert.equal((await send(first, 'room:ready', { ready: 'yes' })).ok, false);

  const firstReady = once(first, 'room:update');
  const secondReady = once(second, 'room:update');
  assert.equal((await send(first, 'room:ready', { ready: true })).ok, true);
  assert.equal((await firstReady)[0].players[0].ready, true);
  assert.equal((await secondReady)[0].players[0].ready, true);
  const bothReadyFirst = once(first, 'room:update');
  const bothReadySecond = once(second, 'room:update');
  assert.equal((await send(second, 'room:ready', { ready: true })).ok, true);
  assert.ok((await bothReadyFirst)[0].players.every((player) => player.ready));
  assert.ok((await bothReadySecond)[0].players.every((player) => player.ready));
  const cancelled = once(first, 'room:update');
  assert.equal((await send(second, 'room:ready', { ready: false })).ok, true);
  assert.deepEqual((await cancelled)[0].players.map((player) => player.ready), [true, false]);

  const updateAfterLeave = once(first, 'room:update');
  second.disconnect();
  const [remaining] = await updateAfterLeave;
  assert.equal(remaining.players.length, 1);
  assert.equal(remaining.players[0].ready, false);
  assert.match(remaining.notice, /left/i);

  const guestJoined = once(first, 'room:update');
  assert.equal((await send(third, 'room:join', { nickname: 'Cy', code: created.lobby.code })).ok, true);
  await guestJoined;
  const hostLeft = once(third, 'room:update');
  first.disconnect();
  assert.deepEqual((await hostLeft)[0].players.map((p) => p.nickname), ['Cy']);
  const thirdDisconnected = once(io.sockets.sockets.get(third.id), 'disconnect');
  third.disconnect();
  await thirdDisconnected;
  const probe = connect(url, { transports: ['websocket'], reconnection: false });
  clients.push(probe);
  await once(probe, 'connect');
  assert.equal((await send(probe, 'room:join', { nickname: 'Dee', code: created.lobby.code })).ok, false);
});
