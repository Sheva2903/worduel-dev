export type Mark = 'correct' | 'present' | 'absent';
export type Guess = { word: string; marks: Mark[] };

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
