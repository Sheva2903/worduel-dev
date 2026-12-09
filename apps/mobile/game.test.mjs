import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateGuess } from './game.ts';
import {
  deleteAt,
  initialCursor,
  isCompleteDraft,
  moveCursor,
  toSlots,
  typeLetterAt,
} from './draft.ts';
import dictionary from '@worduel/shared/dictionary';

const { validWords: words, answers, getWordDefinition } = dictionary;

test('solo answers are valid dictionary words with offline definitions', () => {
  assert.ok(words.has('CRANE'));
  assert.ok(answers.length > 0);
  assert.equal(new Set(answers).size, answers.length);
  assert.ok(answers.every((word) => /^[A-Z]{5}$/.test(word) && words.has(word)));
  assert.ok(answers.every((word) => typeof getWordDefinition(word) === 'string' && getWordDefinition(word).length > 0));
});

test('feedback handles correct, misplaced, absent, and repeated letters', () => {
  assert.deepEqual(evaluateGuess('CRANE', 'APPLE'), [
    'absent', 'absent', 'present', 'absent', 'correct',
  ]);
  assert.deepEqual(evaluateGuess('ALLEY', 'APPLE'), [
    'correct', 'present', 'absent', 'present', 'absent',
  ]);
});

test('free-cursor draft editing supports arbitrary tile insertion and deletion', () => {
  assert.equal(initialCursor(''), 0);
  assert.equal(initialCursor('SL'), 2);
  assert.equal(initialCursor('CRANE'), 4);

  let state = typeLetterAt('', 2, 'a');
  assert.equal(toSlots(state.nextCurrent), '  A  ');
  assert.equal(state.nextCursor, 3);
  assert.equal(isCompleteDraft(state.nextCurrent), false);

  state = deleteAt(state.nextCurrent, 2);
  assert.equal(state.nextCurrent, '');
  assert.equal(state.nextCursor, 2);

  state = deleteAt('CRANE', 1);
  assert.equal(toSlots(state.nextCurrent), 'C ANE');
  assert.equal(state.nextCursor, 1);

  state = deleteAt(state.nextCurrent, 1);
  assert.equal(toSlots(state.nextCurrent), '  ANE');
  assert.equal(state.nextCursor, 0);

  state = typeLetterAt('C ANE', 1, 'r');
  assert.equal(state.nextCurrent, 'CRANE');
  assert.equal(isCompleteDraft(state.nextCurrent), true);

  assert.equal(moveCursor(0, -1), 0);
  assert.equal(moveCursor(4, 1), 4);
  assert.equal(moveCursor(2, -1), 1);
});
