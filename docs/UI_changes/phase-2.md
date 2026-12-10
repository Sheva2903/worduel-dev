# UI Changes — Phase 2

- **Phase:** `2.1`
- **Last updated:** `2026-12-10`
- **Scope:** Full Duel Result & Journal parity with Solo Practice (answer reveal, winner & guess count summary, offline word definition, miniature board, and online duel history details).

## Summary of Changes

1. **Shared Contract Extension (`packages/shared`)**
   - Extended `MatchResult` in `packages/shared/src/index.ts` (and `mockResult` in `packages/shared/src/fixtures.ts`) with `answer`, player's own `guesses`, `winner` summary (`nickname`, `guessesCount`, `solved`), and `opponent` summary (`nickname`, `guessesCount`, `solved`).
   - Extended `HistoryEntry` (`mode: 'duel'`) with optional `answer`, `guesses`, `winnerNickname`, `winnerGuesses`, `solved`, and `opponentNickname`.

2. **Server Duel Result & History Enrichment (`apps/server`)**
   - Updated `apps/server/src/duel.ts` (`matchView`, `finishEnding`, `getState`) so completed matches always return the revealed `answer`, the requesting player's `guesses`, and both `winner` and `opponent` guess counts—only after `match.finished_at` is set.
   - Updated `GET /history` in `apps/server/src/history.ts` to join completed duel targets, the player's own `submissions`, winner nickname/guess count, and opponent nickname without requiring any new database migration.
   - Updated integration tests in `apps/server/lobby.test.mjs` to assert the enriched `MatchResult` and `/history` duel payloads.

3. **Live Duel Result & Journal Parity (`apps/mobile`)**
   - Redesigned the completed state in `apps/mobile/LiveDuel.tsx` to match Solo Practice: outcome badge (`WIN` / `LOSS` / `DRAW` / `NO WINNER`), solver headline (e.g. `Solved in 3 guesses` or `<Player> solved in 4 guesses`), guess-count comparison, revealed `ANSWER` with offline definition from `@worduel/shared/dictionary`, miniature board + `View letter feedback` modal, and `View your journal` action.
   - Updated `apps/mobile/journal.ts`, `apps/mobile/journalClient.ts`, and `apps/mobile/App.tsx` so online duel records in **Journal** display the green answer word, 1-line truncated definition, miniature board, solver/guess summary, and full detail view in `journalEntry`.

---

## Phase 2.1 (`2026-12-10`) — Deuce Draw Rule & Device Data Reset

- **Server (`apps/server/src/duel.ts`, `apps/server/lobby.test.mjs`):** Removed best-guess tie-breaking when a duel ends by `deadline` or `exhausted` without either player solving the word; both cases now settle with `winner_id = null` (`outcome: 'draw'`).
- **Mobile Deuce UI (`apps/mobile/LiveDuel.tsx`, `apps/mobile/journal.ts`, `apps/mobile/App.tsx`):** Updated draw badges, result titles/descriptions, and Journal labels to display **Deuce** (`DEUCE`, `Deuce — it’s a tie`, `Neither player solved`).
- **Device Reset (`apps/mobile/App.tsx`):** Added a **Reset local data** action with confirmation inside **Profile** to clear local SQLite/storage progress, local Journal entries, and the native `SecureStore` guest credential for clean re-testing without reinstalling Expo Go.
