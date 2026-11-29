import assert from 'node:assert/strict';
import test from 'node:test';
import { checkGuess, compareBestGuesses, evaluateGuess, MAX_ATTEMPTS } from '@worduel/shared/game';

test('feedback reserves exact matches before allocating duplicate letters', () => {
  assert.deepEqual(evaluateGuess('PUPPY', 'APPLE'), ['present', 'absent', 'correct', 'absent', 'absent']);
  assert.deepEqual(evaluateGuess('ALLEY', 'APPLE'), ['correct', 'present', 'absent', 'present', 'absent']);
  assert.deepEqual(evaluateGuess('APPLE', 'APPLE'), Array(5).fill('correct'));
});

test('best-row ranking compares greens before yellows and does not add up attempts', () => {
  const row = (word) => ({ word, marks: evaluateGuess(word, 'ABCDE') });
  const green = row('AXXXX');
  const fiveYellow = row('EABCD');
  const fourYellow = row('DABCX');
  assert.equal(compareBestGuesses([green], [fiveYellow]), 1);
  assert.equal(compareBestGuesses([fourYellow], [fiveYellow]), -1);
  assert.equal(compareBestGuesses([fourYellow, fourYellow, fiveYellow], [fiveYellow]), 0);
  assert.equal(compareBestGuesses([], []), 0);
  assert.equal(compareBestGuesses([], [green]), -1);
});

test('guess validation enforces dictionary, attempt cap, and exclusive deadline', () => {
  assert.equal(MAX_ATTEMPTS, 6);
  const validWords = new Set(['APPLE', 'bad!']);
  const deadline = 100;
  assert.equal(checkGuess('APPLE', validWords, 0, deadline - 1, deadline), null);
  assert.equal(checkGuess('APPLE', validWords, MAX_ATTEMPTS - 1, deadline - 1, deadline), null);
  assert.equal(checkGuess('APPLE', validWords, MAX_ATTEMPTS, deadline - 1, deadline), 'NO_ATTEMPTS');
  assert.equal(checkGuess('APPLE', validWords, 0, deadline, deadline), 'MATCH_ENDED');
  assert.equal(checkGuess('APPLE', validWords, 0, deadline + 1, deadline), 'MATCH_ENDED');
  assert.equal(checkGuess('CRANE', validWords, 0, deadline - 1, deadline), 'INVALID_GUESS');
  assert.equal(checkGuess('bad!', validWords, 0, deadline - 1, deadline), 'INVALID_GUESS');
});
