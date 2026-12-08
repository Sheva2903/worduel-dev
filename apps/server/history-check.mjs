import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export function testHistory(url, t) {
  return t.test('solo sync is idempotent and history is private', async () => {
    const request = (path, { method = 'GET', credential, body } = {}) => fetch(`${url}${path}`, {
      method, signal: AbortSignal.timeout(3000),
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(credential ? { Authorization: `Bearer ${credential}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    async function guest(nickname) {
      const response = await request('/guests', { method: 'POST', body: { nickname } });
      assert.equal(response.status, 201);
      return (await response.json()).credential;
    }
    const owner = await guest('Solo test');
    const other = await guest('Other player');
    const outcome = 'win';
    const completedAt = '2026-12-08T12:00:00.000Z';
    const gameId = randomUUID();
    const upload = (credential, body = { outcome, completedAt }) => request(`/single-player-results/${gameId}`, {
      method: 'PUT', credential, body,
    });

    assert.equal((await request('/history')).status, 401);
    const retries = await Promise.all([upload(owner), upload(owner)]);
    assert.deepEqual(retries.map((response) => response.status).sort(), [200, 201]);
    for (const response of retries) assert.deepEqual(await response.json(), { gameId, outcome });
    assert.equal((await upload(owner, { outcome: 'loss', completedAt })).status, 409);
    assert.equal((await upload(other)).status, 403);
    assert.equal((await upload(owner, { outcome, completedAt: '2026-02-30T12:00:00Z' })).status, 400);

    const history = await request('/history', { credential: owner });
    assert.equal(history.status, 200);
    assert.deepEqual(await history.json(), [{ id: gameId, mode: 'solo', outcome, completedAt }]);
    const counts = await request('/statistics', { credential: owner });
    assert.equal(counts.status, 200);
    assert.deepEqual(await counts.json(), { gamesPlayed: 1, wins: 1, losses: 0 });
    assert.deepEqual(await (await request('/history', { credential: other })).json(), []);
  });
}
