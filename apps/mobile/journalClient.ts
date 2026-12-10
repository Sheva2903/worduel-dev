import { useEffect, useEffectEvent, useState } from 'react';
import { AppState } from 'react-native';
import { useNetworkState } from 'expo-network';
import type { GuestSession, HistoryEntry, SoloResultInput } from '@worduel/shared';
import { guestSessionStore } from './guestSessionStorage';
import { getGuestSession } from './lobbyClient';
import type { SoloRecord } from './storage';

function isGuessList(value: unknown): boolean {
  return Array.isArray(value) && value.length <= 6 && value.every((guess) =>
    Boolean(guess) && typeof guess === 'object' && 'word' in guess && 'marks' in guess &&
    typeof guess.word === 'string' && /^[A-Z]{5}$/.test(guess.word) &&
    Array.isArray(guess.marks) && guess.marks.length === 5 &&
    guess.marks.every((mark: unknown) => mark === 'correct' || mark === 'present' || mark === 'absent'),
  );
}

function isHistoryEntry(value: unknown): value is HistoryEntry {
  if (!value || typeof value !== 'object' || !('id' in value) || !('completedAt' in value) ||
      !('mode' in value) || !('outcome' in value) || typeof value.id !== 'string' ||
      typeof value.completedAt !== 'string' || !Number.isFinite(Date.parse(value.completedAt))) return false;
  const { mode, outcome } = value;
  if (mode === 'solo') return outcome === 'win' || outcome === 'loss';
  if (mode !== 'duel' || !(outcome === 'win' || outcome === 'loss' || outcome === 'draw' || outcome === 'no_winner')) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  if (entry.answer !== undefined && (typeof entry.answer !== 'string' || !/^[A-Z]{5}$/.test(entry.answer))) return false;
  if (entry.guesses !== undefined && !isGuessList(entry.guesses)) return false;
  if (entry.winnerNickname !== undefined && typeof entry.winnerNickname !== 'string') return false;
  if (entry.winnerGuesses !== undefined && (typeof entry.winnerGuesses !== 'number' || !Number.isInteger(entry.winnerGuesses) || entry.winnerGuesses < 0)) return false;
  if (entry.solved !== undefined && typeof entry.solved !== 'boolean') return false;
  if (entry.opponentNickname !== undefined && typeof entry.opponentNickname !== 'string') return false;
  return true;
}

async function journalRequest(
  serverUrl: string, session: GuestSession, signal: AbortSignal, path: string, body?: SoloResultInput,
) {
  if (signal.aborted) throw new Error('Journal request cancelled.');
  const timeout = new AbortController();
  const stop = () => timeout.abort();
  const timer = setTimeout(stop, 8_000);
  signal.addEventListener('abort', stop, { once: true });
  try {
    const response = await fetch(`${serverUrl}${path}`, {
      method: body ? 'PUT' : 'GET',
      headers: { Authorization: `Bearer ${session.credential}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: timeout.signal,
    });
    if (!response.ok) {
      await response.text();
      return { ok: false as const, status: response.status };
    }
    const data: unknown = await response.json();
    return { ok: true as const, data };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

type JournalStatus = 'local' | 'loading' | 'online' | 'unavailable' | 'partial';

export function useJournal(
  serverUrl: string | null, nickname: string, records: SoloRecord[], ready: boolean, visible: boolean,
  markSynced: (ids: Set<string>, scope: string) => boolean,
) {
  const { isConnected } = useNetworkState();
  const [refreshKey, setRefreshKey] = useState(0);
  const [result, setResult] = useState<{ rows: HistoryEntry[]; status: JournalStatus }>({ rows: [], status: 'local' });
  const lastGameId = records[0]?.id;
  const sync = useEffectEvent(async (origin: string, name: string, showHistory: boolean, signal: AbortSignal) => {
    // Pending records and timestamps are written before any upload is attempted.
    const pending = records.filter((record) => !record.syncedTo?.startsWith(`${origin}|`));
    if (!showHistory && !pending.length) return;
    if (showHistory) setResult({ rows: [], status: 'loading' });
    try {
      const session = await getGuestSession(origin, name, guestSessionStore, signal);
      const synced = new Set<string>();
      let partial = false;
      try {
        for (const { id, outcome, completedAt, syncedTo } of pending) {
          if (syncedTo === `${origin}|${session.playerId}`) continue;
          const reply = await journalRequest(origin, session, signal, `/single-player-results/${id}`, { outcome, completedAt });
          if (reply.ok) {
            const receipt = reply.data;
            if (!receipt || typeof receipt !== 'object' || !('gameId' in receipt) || receipt.gameId !== id ||
                !('outcome' in receipt) || receipt.outcome !== outcome) throw new Error('Invalid result receipt.');
            synced.add(id);
          } else if (reply.status === 403 || reply.status === 409) partial = true;
          else throw new Error('Could not sync your solo results.');
        }
      } finally {
        if (!signal.aborted && synced.size && !markSynced(synced, `${origin}|${session.playerId}`)) partial = true;
      }
      if (!showHistory || signal.aborted) return;
      const response = await journalRequest(origin, session, signal, '/history');
      if (!response.ok || !Array.isArray(response.data) || !response.data.every(isHistoryEntry)) {
        throw new Error('Could not load online history.');
      }
      if (!signal.aborted) setResult({ rows: response.data, status: partial ? 'partial' : 'online' });
    } catch {
      if (!signal.aborted && showHistory) setResult({ rows: [], status: 'unavailable' });
    }
  });

  useEffect(() => {
    if (!serverUrl || !ready) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setRefreshKey((key) => key + 1);
    });
    return () => subscription.remove();
  }, [serverUrl, ready]);

  useEffect(() => {
    if (!serverUrl || !ready || isConnected === false) {
      setResult({ rows: [], status: 'local' });
      return;
    }
    const controller = new AbortController();
    void sync(serverUrl, nickname.trim(), visible, controller.signal);
    return () => controller.abort();
  }, [serverUrl, ready, isConnected, nickname, visible, lastGameId, refreshKey]);

  return {
    rows: isConnected === false ? [] : result.rows,
    status: isConnected === false ? 'local' as const : result.status,
    refresh: () => setRefreshKey((key) => key + 1),
  };
}
