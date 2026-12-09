import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { emptyData, loadData, saveData } from './storage.ts';
import { mergeJournal } from './journal.ts';
import { sqliteStorage } from './sqliteStorage.ts';
import { openStorage as openWebStorage } from './persistence.web.ts';

function databaseAdapter(db) {
  return {
    execSync: (sql) => db.exec(sql),
    getFirstSync: (sql) => db.prepare(sql).get() ?? null,
    runSync: (sql, ...params) => db.prepare(sql).run(...params),
  };
}

const guess = { word: 'CRANE', marks: ['absent', 'absent', 'present', 'absent', 'correct'] };

test('SQLite restores nickname, an in-progress game and a completed journal atomically', () => {
  const directory = mkdtempSync(join(resolve(tmpdir()), 'worduel-storage-'));
  const filename = join(directory, 'test.db');
  let db;
  try {
    db = new DatabaseSync(filename);
    const storage = sqliteStorage(databaseAdapter(db));
    assert.deepEqual(loadData(storage, randomUUID), emptyData());

    const game = { answer: 'APPLE', dictionaryVersion: 'test-1', guesses: [guess], current: 'S L' };
    const active = { ...emptyData(), nickname: 'Ada', activeSolo: game };
    saveData(storage, active);
    db.close();
    db = undefined;
    db = new DatabaseSync(filename);
    const reopened = sqliteStorage(databaseAdapter(db));
    assert.deepEqual(loadData(reopened, randomUUID), active);

    const record = { mode: 'solo', outcome: 'win', guesses: [guess], answer: 'APPLE', id: randomUUID(), completedAt: '2026-12-08T12:00:00.000Z' };
    const finished = { ...active, activeSolo: null, records: [record] };
    saveData(reopened, finished);
    db.close();
    db = undefined;
    db = new DatabaseSync(filename);
    assert.deepEqual(loadData(sqliteStorage(databaseAdapter(db)), randomUUID), finished);
  } finally {
    db?.close();
    assert.equal(dirname(directory), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith('worduel-storage-'));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('invalid or newer saved data is rejected without overwriting it', () => {
  for (const raw of ['not json', JSON.stringify({ ...emptyData(), version: 3 }), JSON.stringify({ ...emptyData(), activeSolo: { answer: 'X' } })]) {
    let value = raw;
    const storage = { read: () => value, write: (next) => { value = next; } };
    assert.throws(() => loadData(storage, randomUUID));
    assert.equal(value, raw);
  }
});

test('failed writes leave previously stored data intact', () => {
  const original = JSON.stringify(emptyData());
  const storage = { read: () => original, write: () => { throw new Error('disk full'); } };
  assert.throws(() => saveData(storage, { ...emptyData(), nickname: 'Ada' }), /disk full/);
  assert.equal(loadData(storage, randomUUID).nickname, 'Player');
});

test('browser preview restores the same saved data', () => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  try {
    const data = { ...emptyData(), nickname: 'Ada' };
    saveData(openWebStorage(), data);
    assert.deepEqual(loadData(openWebStorage(), randomUUID), data);
  } finally {
    delete globalThis.localStorage;
  }
});


test('legacy results migrate once and merge with their uploaded copies', () => {
  const state = { ...emptyData(), version: 1, records: [
    { mode: 'solo', outcome: 'win', guesses: [guess], answer: 'APPLE', date: '8/12/2026' },
  ] };
  let saved = JSON.stringify(state);
  const storage = { read: () => saved, write: (next) => { saved = next; } };
  const migrated = loadData(storage, randomUUID);
  const [local] = migrated.records;
  assert.equal(migrated.version, 2);
  assert.equal(local.date, state.records[0].date);
  assert.equal(local.syncedTo, undefined);
  assert.deepEqual(loadData(storage, () => assert.fail('must not generate another ID')), migrated);
  const uploaded = { id: local.id, mode: 'solo', outcome: local.outcome, completedAt: local.completedAt };
  const duel = { id: randomUUID(), mode: 'duel', outcome: 'no_winner', completedAt: '2026-12-08T13:00:00.000Z' };
  assert.deepEqual(mergeJournal([local], [uploaded, duel], []), [duel, local]);
  assert.deepEqual(mergeJournal([local], [], []), [local]);
});
