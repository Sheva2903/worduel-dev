import type { Guess } from './game';
import type { SoloResultInput } from '@worduel/shared';

export type SoloRecord = SoloResultInput & {
  id: string;
  mode: 'solo';
  guesses: Guess[];
  answer: string;
  date?: string;
  syncedTo?: string;
};

export type SoloGame = {
  answer: string;
  dictionaryVersion: string;
  guesses: Guess[];
  current: string;
};

export type SavedData = {
  version: 2;
  nickname: string;
  activeSolo: SoloGame | null;
  records: SoloRecord[];
};

export type Storage = {
  read(): string | null;
  write(value: string): void;
};

export const emptyData = (): SavedData => ({
  version: 2,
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
    typeof value.current === 'string' && /^[A-Z ]{0,5}$/.test(value.current);
}

type LegacyRecord = Pick<SoloRecord, 'mode' | 'outcome' | 'guesses' | 'answer'>;

function hasSoloDetails(value: unknown): value is LegacyRecord & Record<string, unknown> {
  return isObject(value) && value.mode === 'solo' && (value.outcome === 'win' || value.outcome === 'loss') &&
    isGuesses(value.guesses) && typeof value.answer === 'string' && /^[A-Z]{5}$/.test(value.answer);
}

function isRecord(value: unknown): value is SoloRecord {
  return hasSoloDetails(value) && typeof value.id === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value.id) &&
    typeof value.completedAt === 'string' && Number.isFinite(Date.parse(value.completedAt)) &&
    (value.date === undefined || typeof value.date === 'string') &&
    (value.syncedTo === undefined || typeof value.syncedTo === 'string');
}

function isLegacyRecord(value: unknown): value is LegacyRecord & { date: string } {
  return hasSoloDetails(value) && typeof value.date === 'string';
}

export function loadData(storage: Storage, newId: () => string): SavedData {
  const raw = storage.read();
  if (raw === null) return emptyData();
  const value: unknown = JSON.parse(raw);
  if (isObject(value) && typeof value.nickname === 'string' && value.nickname.trim() && value.nickname.length <= 20 &&
      (value.activeSolo === null || isSoloGame(value.activeSolo)) && Array.isArray(value.records)) {
    const { nickname, activeSolo, records } = value;
    if (value.version === 2 && records.every(isRecord)) return { version: 2, nickname, activeSolo, records };
    if (value.version === 1 && records.every(isLegacyRecord)) {
      // V1 stored a locale-dependent display date, not an instant. Preserve its text and the saved order.
      const migrated: SavedData = { version: 2, nickname, activeSolo, records: records.map((record, index) => ({
        ...record, id: newId(), completedAt: new Date(-index).toISOString(),
      })) };
      saveData(storage, migrated);
      return migrated;
    }
  }
  throw new Error('Saved data has an unsupported or invalid format');
}

export function saveData(storage: Storage, data: SavedData): void {
  // These short local histories and the current puzzle are stored atomically.
  storage.write(JSON.stringify(data));
}
