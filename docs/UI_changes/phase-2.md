# UI Changes — Phase 2

- **Phase:** `2.0`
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
