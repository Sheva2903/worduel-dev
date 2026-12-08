# Worduel — Phase 2 handoff

**Release scope:** offline solo, private two-player duels, and a combined Journal. See the [README](../README.md#phase-2-release) for one Android APK, Render/Neon deployment, and the local fallback. The [Phase 1 spec](https://github.com/Sheva2903/mobile_dev_report/blob/main/report/sections/2-functional-requirements.tex) remains the acceptance baseline.

**Verified locally:** workspace typecheck, compiled server build and migrations, 7 mobile checks, 18 server checks against PostgreSQL, and Android/iOS bundle exports. Hosted deployment, APK installation, and physical-device results are not yet recorded.

| Spec | Evidence from this checkout |
| --- | --- |
| FR-01–10, NFR-03 | Mobile rules and SQLite tests verified validation, repeat-letter feedback and saved data. PostgreSQL tests covered guest credentials. Check the physical-device flow in the rehearsal below. |
| FR-11–22, NFR-04/09 | PostgreSQL suite passed room/Ready flows, match rules, result retention, disconnects, restart recovery, and idempotent guess retries. |
| FR-23–24 | Mobile tests passed save migration and deduplication; PostgreSQL tests passed authenticated upload retries, history and counts. Check the online/offline transition on the installed app. |
| NFR-01/02/05–08 | Rules are shared and tested; Android and iOS JS exports are not an installation test. Check actual timings, rendered tile cues, OS versions and hosted TLS in the rehearsal. |

## One release rehearsal

1. Open the installed build on airplane mode. Start solo, reject an invalid word, enter a valid one, close/reopen the app and finish the puzzle. The Journal shows one solo result; an unfinished puzzle does not count.
2. Reconnect, open the Journal and verify the new result appears exactly once after refresh. Start a duel on two native phones. Check both Ready, opponent tiles show feedback but no letters, brief network loss restores the board, and both phones agree on the result.
3. Leave the result on one phone. Read it on the other, then leave. Both can start a fresh room. Verify the duel appears in the online Journal with the correct count and disappears from the offline totals.
4. Record devices/OS and network, confirm HTTPS/WSS and Neon TLS, and check readable layouts and the three tile symbols. On that same run, record whether input-to-feedback meets **100 ms solo / 500 ms duel**, and whether the opponent update arrives within **1 s of server acceptance** (use synchronized timestamps if reporting a measurement).

## Changes and declaration

- The approved architecture and game rules are unchanged. Room cleanup removes the lobby without removing completed results. Live duel journal entries use the summary from the Phase 1 API contract; locally saved solo entries still show their board. Old solo saves retain their original date labels and order, since the old app did not store a UTC completion timestamp.
- Tile feedback now appears immediately with a symbol as well as color. The deliberate staggered reveal was removed to avoid violating the solo feedback target.
- Auto-reconnect applies to network interruption and server recovery while the client retains its session state. A force-quit does not reopen an in-progress duel; solo progress and the guest credential persist normally.
- **AI use:** ChatGPT via DeepSeek Harness assisted with code, documentation, and regression tests for room lifecycle and Journal sync. Each team member should add their own implementation/review contributions and be prepared to explain them in the defence.

**Submit:** APK/link, source revision, and this note with the recorded device results. Add slides or video only if the LMS requires them.
