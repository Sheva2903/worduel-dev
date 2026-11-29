import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateGuess } from './game.ts';
import dictionary from '@worduel/shared/dictionary';

const { validWords: words, answers } = dictionary;

test('solo answers are valid dictionary words', () => {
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
