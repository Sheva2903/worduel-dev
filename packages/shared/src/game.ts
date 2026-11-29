export type Mark = 'correct' | 'present' | 'absent';
export type Guess = { word: string; marks: Mark[] };
export const MAX_ATTEMPTS = 6;
export const DUEL_DURATION_MS = 5 * 60 * 1000;

export function evaluateGuess(word: string, answer: string): Mark[] {
  const marks: Mark[] = Array(5).fill('absent');
  const remaining = answer.split('');
  for (let i = 0; i < 5; i++) {
    if (word[i] === remaining[i]) {
      marks[i] = 'correct';
      remaining[i] = '';
    }
  }
  for (let i = 0; i < 5; i++) {
    if (marks[i] === 'correct') continue;
    const index = remaining.indexOf(word[i]);
    if (index !== -1) {
      marks[i] = 'present';
      remaining[index] = '';
    }
  }
  return marks;
}

function bestScore(guesses: Guess[]): number {
  // A green outweighs any possible number of yellows in a single row.
  return Math.max(0, ...guesses.map(({ marks }) => marks.reduce((score, mark) =>
    score + (mark === 'correct' ? 6 : mark === 'present' ? 1 : 0), 0)));
}

export function compareBestGuesses(first: Guess[], second: Guess[]): number {
  return Math.sign(bestScore(first) - bestScore(second));
}

export function checkGuess(word: string, validWords: ReadonlySet<string>, attempts: number, now: number, deadline: number) {
  if (now >= deadline) return 'MATCH_ENDED';
  if (attempts >= MAX_ATTEMPTS) return 'NO_ATTEMPTS';
  if (!/^[A-Z]{5}$/.test(word) || !validWords.has(word)) return 'INVALID_GUESS';
  return null;
}
