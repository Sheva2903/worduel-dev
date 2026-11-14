import type { Guess } from './game';

export type RecordItem = {
  mode: 'solo' | 'match';
  outcome: 'win' | 'loss' | 'draw';
  guesses: Guess[];
  answer: string;
  date: string;
};

export type SoloGame = {
  answer: string;
  dictionaryVersion: string;
  guesses: Guess[];
  current: string;
};

export type SavedData = {
  version: 1;
  nickname: string;
  activeSolo: SoloGame | null;
  records: RecordItem[];
};

export type Storage = {
  read(): string | null;
  write(value: string): void;
};

export const emptyData = (): SavedData => ({
  version: 1,
  nickname: 'Player',
  activeSolo: null,
  records: [],
});

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGuesses(value: unknown): value is Guess[] {
  return Array.isArray(value) && value.length <= 6 && value.every((guess) =>
    isObject(guess) && typeof guess.word === 'string' && /^[A-Z]{5}$/.test(guess.word) &&
    Array.isArray(guess.marks) && guess.marks.length === 5 &&
    guess.marks.every((mark: unknown) => mark === 'correct' || mark === 'present' || mark === 'absent'),
  );
}

function isSoloGame(value: unknown): value is SoloGame {
  return isObject(value) && typeof value.answer === 'string' && /^[A-Z]{5}$/.test(value.answer) &&
    typeof value.dictionaryVersion === 'string' && value.dictionaryVersion.length > 0 &&
    isGuesses(value.guesses) && value.guesses.length < 6 &&
    typeof value.current === 'string' && /^[A-Z]{0,5}$/.test(value.current);
}

function isRecord(value: unknown): value is RecordItem {
  return isObject(value) && value.mode === 'solo' &&
    (value.outcome === 'win' || value.outcome === 'loss') &&
    isGuesses(value.guesses) && typeof value.answer === 'string' && /^[A-Z]{5}$/.test(value.answer) &&
    typeof value.date === 'string';
}

export function loadData(storage: Storage): SavedData {
  const raw = storage.read();
  if (raw === null) return emptyData();
  const value: unknown = JSON.parse(raw);
  if (!isObject(value) || value.version !== 1 || typeof value.nickname !== 'string' ||
      !value.nickname.trim() || value.nickname.length > 20 ||
      !(value.activeSolo === null || isSoloGame(value.activeSolo)) ||
      !Array.isArray(value.records) || !value.records.every(isRecord)) {
    throw new Error('Saved data has an unsupported or invalid format');
  }
  return value as SavedData;
}

export function saveData(storage: Storage, data: SavedData): void {
  // shortcut: the complete journal is rewritten for each keypress; split it into rows if histories become large.
  storage.write(JSON.stringify(data));
}
