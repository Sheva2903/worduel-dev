import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluateGuess } from './game.ts';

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
