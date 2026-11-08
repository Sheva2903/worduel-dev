import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluateGuess } from './game.ts';
import { demoAnswer, demoWords, sampleGames } from './prototypeData.ts';

test('solo answers are valid dictionary words', () => {
  const words = new Set(JSON.parse(readFileSync(new URL('./words.json', import.meta.url))));
  const answers = JSON.parse(readFileSync(new URL('./answers.json', import.meta.url)));
  assert.ok(words.has('CRANE'));
  assert.ok(answers.length > 0);
  assert.equal(new Set(answers).size, answers.length);
  assert.ok(answers.every((word) => /^[A-Z]{5}$/.test(word) && words.has(word)));
});

test('feedback handles correct, misplaced, absent, and repeated letters', () => {
  assert.deepEqual(evaluateGuess('CRANE', 'APPLE'), [
    'absent', 'absent', 'present', 'absent', 'correct',
  ]);
  assert.deepEqual(evaluateGuess('ALLEY', 'APPLE'), [
    'correct', 'present', 'absent', 'present', 'absent',
  ]);
});

test('both sample games are valid wins', () => {
  assert.deepEqual(sampleGames.map((game) => game.mode), ['solo', 'match']);
  for (const { words } of sampleGames) {
    assert.ok(words.length <= 6);
    assert.equal(words.at(-1), demoAnswer);
    assert.ok(words.every((word) => demoWords.has(word)));
    assert.ok(words.slice(0, -1).every((word) => word !== demoAnswer));
    assert.ok(evaluateGuess(words.at(-1), demoAnswer).every((mark) => mark === 'correct'));
  }
});
