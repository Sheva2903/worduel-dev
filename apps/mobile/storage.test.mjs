import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { emptyData, loadData, saveData } from './storage.ts';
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
    assert.deepEqual(loadData(storage), emptyData());

    const game = { answer: 'APPLE', dictionaryVersion: 'test-1', guesses: [guess], current: 'SL' };
    const active = { ...emptyData(), nickname: 'Ada', activeSolo: game };
    saveData(storage, active);
    db.close();
    db = undefined;
    db = new DatabaseSync(filename);
    const reopened = sqliteStorage(databaseAdapter(db));
    assert.deepEqual(loadData(reopened), active);

    const record = { mode: 'solo', outcome: 'win', guesses: [guess], answer: 'APPLE', date: 'today' };
    const finished = { ...active, activeSolo: null, records: [record] };
    saveData(reopened, finished);
    db.close();
    db = undefined;
    db = new DatabaseSync(filename);
    assert.deepEqual(loadData(sqliteStorage(databaseAdapter(db))), finished);
  } finally {
    db?.close();
    assert.equal(dirname(directory), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith('worduel-storage-'));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('invalid or newer saved data is rejected without overwriting it', () => {
  for (const raw of ['not json', JSON.stringify({ ...emptyData(), version: 2 }), JSON.stringify({ ...emptyData(), activeSolo: { answer: 'X' } })]) {
    let value = raw;
    const storage = { read: () => value, write: (next) => { value = next; } };
    assert.throws(() => loadData(storage));
    assert.equal(value, raw);
  }
});

test('failed writes leave previously stored data intact', () => {
  const original = JSON.stringify(emptyData());
  const storage = { read: () => original, write: () => { throw new Error('disk full'); } };
  assert.throws(() => saveData(storage, { ...emptyData(), nickname: 'Ada' }), /disk full/);
  assert.equal(loadData(storage).nickname, 'Player');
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
    assert.deepEqual(loadData(openWebStorage()), data);
  } finally {
    delete globalThis.localStorage;
  }
});
