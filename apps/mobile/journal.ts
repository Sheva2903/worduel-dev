import type { Guess, HistoryEntry } from '@worduel/shared';
import type { SoloRecord } from './storage';

export type JournalRecord = {
  id: string;
  mode: 'solo' | 'duel';
  outcome: HistoryEntry['outcome'];
  completedAt: string;
  guesses?: Guess[];
  answer?: string;
  date?: string;
};

export function mergeJournal(local: SoloRecord[], online: HistoryEntry[], preview: JournalRecord[]): JournalRecord[] {
  const entries = new Map<string, JournalRecord>();
  for (const record of online) entries.set(`${record.mode}:${record.id}`, record);
  for (const record of local) entries.set(`solo:${record.id}`, record);
  return [...entries.values(), ...preview].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
}

export function outcomeLabel(outcome: JournalRecord['outcome']) {
  return outcome === 'no_winner' ? 'No winner' : { win: 'Win', loss: 'Loss', draw: 'Draw' }[outcome];
}

export function displayDate(record: JournalRecord) {
  return record.date ?? new Date(record.completedAt).toLocaleDateString();
}
