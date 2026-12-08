# Worduel implementation roadmap

The [Phase 1 specification](https://github.com/Sheva2903/mobile_dev_report/blob/main/report/sections/2-functional-requirements.tex) defines the release scope. Keep offline solo, private two-player duels, and a completed-game Journal on the existing Expo, Socket.IO, and PostgreSQL stack.

| Workstream | Implementation status |
| --- | --- |
| Offline solo and guest identity | Implemented: versioned shared dictionary, resume and local journal in SQLite, native guest credential in SecureStore. |
| Native private duels | Implemented: Ready lobby, authoritative timer and outcomes, redacted opponent updates, and network reconnect/server restart recovery. Browser preview is simulated. |
| Lifecycle (FR-17) | Implemented: empty waiting rooms expire after 30 minutes and completed rooms close after both result exits or 30 seconds; authorized results survive closure. |
| Journal and sync (FR-23/24) | Implemented: stable IDs, migration of legacy local results, retry-safe sync, and online duel history. Offline counts use saved solo games. |

The remaining release steps are to publish the [hosted build](../README.md#phase-2-release) and record the [single release rehearsal](phase-2-handoff.md#one-release-rehearsal). Keep accounts, public rooms, chat, rematches, and cross-device restoration out of scope.
