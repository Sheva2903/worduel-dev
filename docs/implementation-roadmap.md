# Worduel implementation roadmap

The course submission should demonstrate offline solo practice, a private duel between two phones, and a journal that shows completed games and basic counts. Keep the existing Expo app, shared TypeScript game rules, single Node.js and Socket.IO server, and PostgreSQL database. The [course specification](https://github.com/Sheva2903/mobile_dev_report/blob/main/report/sections/2-functional-requirements.tex) defines the release scope.

## Session handoff

- Offline solo play, saved progress, and the local journal work. On native with `EXPO_PUBLIC_WORDUEL_SERVER_URL` set, two players can use persistent guest sessions to create a room, Ready, play a server-authoritative duel, and see its result. The browser preview uses the mock lobby.
- The server settles deadlines even when both players are offline. Its 30-second reconnect window survives server restarts and handles lobby departure, forfeits, and matches that end without a winner. Apply migration `002_disconnect_grace.sql` with `npm run migrate --workspace @worduel/server` on existing databases.
- Typecheck, server build, 14 PostgreSQL-backed server tests, six mobile tests, and Android, iOS, and web bundle exports passed. A two-client harness verified reconnection after server restart. Physical-device verification is open, and force-quitting the app loses its room reference.

**Next batch** Complete room retention under FR-17. Expire empty rooms after 30 minutes and close completed rooms after both players leave the result screen or 30 seconds elapse. Keep completed match records available for history.

## 1. Play a real duel on two phones

The [two-device walkthrough](prototype-walkthrough.md#live-lobby-on-two-native-app-instances) covers both checkpoints. First verify that both players can create, join, and leave rooms. Then verify Ready, a solve, and a timeout on native devices.

**Done when** two physical phones can create and join a private room, Ready into the same duel, see color-only opponent updates, and both receive consistent outcomes. An invalid guess uses no attempt. Returning Home leaves both players able to start another duel. Covers the mobile parts of FR-01, FR-11–15, and FR-18–21.

## 2. Make interruptions and expiry predictable

Deadline settlement now runs on the server. Each active duel has one timer, and startup uses PostgreSQL to recover deadlines and settle overdue duels. Timers and participant state requests use the same settlement transaction.

Lobby and duel disconnect times survive restart. A reconnect fetches an authorized snapshot before unlocking input. The server resolves grace expiry with the same room timer used for the match deadline.

The remaining room lifecycle work is timed expiry for empty rooms and closing completed rooms after both result-screen departures or 30 seconds. Completed matches should stay available to participants for history.

**Done when** a quick reconnect restores the board, a sole disconnected player forfeits after 30 seconds from server detection, and staggered disconnects follow BR-07. A deadline tied with grace expiry is scored by best guess. Both grace periods expiring produces a no-winner result distinct from a draw. A restart preserves recorded disconnect times and starts grace for losses first detected during recovery. A recovered Ready lobby can start once both players are connected again. The server settles deadlines with both phones offline, expires empty rooms after 30 minutes, and closes completed rooms after both result-screen departures or 30 seconds. Completed results remain available to participants. Covers FR-16–17, FR-21–22, NFR-04, and NFR-09.

## 3. Finish the journal, counts, and solo sync

Use the existing journal as the Home entry point for history and basic statistics. Give solo results stable game IDs and persist pending uploads alongside local completion. Preserve existing saves when migrating and assign IDs to older records once. Implement authenticated solo upload, history, and statistics using the routes in the [API specification](https://github.com/Sheva2903/mobile_dev_report/blob/main/report/sections/5-data-and-api.tex). Drain pending uploads on online launch or foreground return, with retries using the original ID. Deduplicate pending local and uploaded entries when showing online totals.

**Done when** offline solo history and counts work with the server down, completed duels appear online, and a solo result completed offline appears once after reconnecting and retrying. Unfinished games contribute nothing. Draws and no-winner results count as played games. Covers FR-02 and FR-23–24.

## 4. Rehearse and verify the submission

Use the report's single Render service and Neon PostgreSQL deployment for the hosted demo. Bring it up after the first two-phone duel so deployment problems surface early. Keep a local two-phone setup as a fallback. For submission, verify HTTPS/WSS and database TLS, and record the tested Android and iOS versions. Check narrow screens, color-independent tile cues, screen-reader labels, and loading and recovery states on the main flows.

Run the workspace typecheck, server build, mobile tests, and PostgreSQL integration tests. Extend the existing integration suite for recovery, expiry, and repeated uploads. Rehearse offline solo resume, a two-phone duel, reconnect and expiry, and history sync. Record the device and network conditions and check the latency targets of 100 ms for solo feedback, 500 ms for duel feedback, and 1 second for the opponent board update. Record the result of each course requirement in the report's traceability section. [Non-functional requirements](https://github.com/Sheva2903/mobile_dev_report/blob/main/report/sections/3-non-functional-requirements.tex)

Keep additional modes, public rooms, chat, rematches, accounts, and cross-device restoration outside this release. Complete the two-phone duel before starting the lifecycle and journal work.
