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
  winnerNickname?: string;
  winnerGuesses?: number;
  solved?: boolean;
  opponentNickname?: string;
};

export function mergeJournal(local: SoloRecord[], online: HistoryEntry[], preview: JournalRecord[]): JournalRecord[] {
  const entries = new Map<string, JournalRecord>();
  for (const record of online) entries.set(`${record.mode}:${record.id}`, record);
  for (const record of local) entries.set(`solo:${record.id}`, record);
  return [...entries.values(), ...preview].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
}

export function outcomeLabel(outcome: JournalRecord['outcome']) {
  return outcome === 'no_winner' ? 'No winner' : { win: 'Win', loss: 'Loss', draw: 'Deuce' }[outcome];
}

export function duelSummaryLabel(record: JournalRecord): string | null {
  if (record.mode !== 'duel') return null;
  if (record.solved && record.winnerNickname && record.winnerGuesses !== undefined) {
    const unit = record.winnerGuesses === 1 ? 'guess' : 'guesses';
    if (record.outcome === 'win') {
      return `Solved in ${record.winnerGuesses} ${unit}${record.opponentNickname ? ` vs ${record.opponentNickname}` : ''}`;
    }
    return `${record.winnerNickname} solved in ${record.winnerGuesses} ${unit}`;
  }
  if (record.outcome === 'draw') {
    return `Neither player solved${record.opponentNickname ? ` · vs ${record.opponentNickname}` : ''}`;
  }
  return record.opponentNickname ? `vs ${record.opponentNickname}` : null;
}

export function displayDate(record: JournalRecord) {
  return record.date ?? new Date(record.completedAt).toLocaleDateString();
}
