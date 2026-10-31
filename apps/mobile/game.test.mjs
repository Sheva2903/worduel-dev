import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateGuess } from './game.ts';
import { demoAnswer, demoWords, sampleGames } from './prototypeData.ts';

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
