# Worduel

Worduel is a Wordle-inspired mobile game with offline solo play and a server-authoritative two-player duel. The Expo app supports live private duels on native devices.

The commands below use Windows PowerShell. Run them from the repository root.

## Mobile preview

Use Node.js 24 (24.3 or later) and npm:

```powershell
npm ci
npm run mobile
```

Open the QR code in Expo Go, or press `a` for Android or `w` for web. Solo mode works offline and preserves your nickname, unfinished puzzle, and completed games on the device (SQLite on native, local storage on web). The mock lobby uses `DEMO42`. For the native live lobby, follow the [two-device walkthrough](docs/prototype-walkthrough.md#live-lobby-on-two-native-app-instances).

Both modes use the same versioned dictionary. Guess words come from the five-letter subset of the [Letterpress word list](https://github.com/lorenbrichter/Words/tree/f4976d6a6d34beb431dec8d4b443a138f4dc8bee) ([CC0 1.0](https://github.com/lorenbrichter/Words/blob/f4976d6a6d34beb431dec8d4b443a138f4dc8bee/LICENSE)); targets come from the [original Wordle answer list](https://gist.github.com/cfreshman/a03ef2cba789d8cf00c08f767e0fad7b/c46f451920d5cf6326d550fb2d6abb1642717852). Both lists are normalized to uppercase.

## Run the backend locally

Start Docker Desktop (or Docker Engine with Compose):

```powershell
docker compose up -d --wait db
$env:DATABASE_URL = 'postgresql://worduel:worduel@127.0.0.1:5433/worduel'
npm run migrate --workspace @worduel/server
npm run server
```

If port 5433 is occupied, set `$env:WORDUEL_POSTGRES_PORT` before starting Compose and update the port in `DATABASE_URL`. Compose preserves data between runs; `docker compose stop db` stops PostgreSQL without deleting it.

The server binds to `127.0.0.1:3000` by default (`HOST` and `PORT` override these). `GET /health` checks the database connection. These credentials and the unencrypted HTTP service are for local development only. Run `npm run build:server` and `npm run start --workspace @worduel/server` for the compiled server.

### Backend contract and verification

- `POST /guests` accepts `{ "nickname": "Ada" }` and returns a player ID and credential. `PATCH /guest` accepts the same body and requires `Authorization: Bearer <credential>`. Never put credentials in logs or use a nickname or room code as a credential.
- Socket.IO uses WebSocket and `auth: { credential }`. A newer connection replaces the previous socket for the same player. See the [typed commands and snapshots](packages/shared/src/index.ts) and [UI fixtures](packages/shared/src/fixtures.ts). Use `state:get` with the match ID to recover a snapshot, and ignore updates older than the latest version shown. Reuse the same submission UUID for a retry of the same word.
- Two connected Ready players start one duel with a common five-minute deadline. New guesses at or after the deadline are rejected. The server settles unresolved duels by best-guess score, including when both players are offline. At startup it settles overdue duels and reschedules future deadlines. Participants can also request the result with `state:get`.
- Disconnects have a 30-second grace period from server detection. The client restores the room snapshot when its socket reconnects. The server persists disconnect times and resolves lobby departures, forfeits, and matches that end without a winner. A match deadline wins a tie with grace expiry.

Run the automated checks in a separate PowerShell terminal; PostgreSQL must be running for the integration tests:

```powershell
npm run typecheck
npm run build:server
npm run test --workspace @worduel/mobile
$env:TEST_DATABASE_URL = 'postgresql://worduel:worduel@127.0.0.1:5433/worduel'
npm run test --workspace @worduel/server
```

PowerShell environment variables are scoped to the current terminal and its child processes. The server suite starts its own ephemeral HTTP server and isolates its data in a temporary PostgreSQL schema. It runs pure rules tests without a database, but skips the two-client integration scenarios unless `TEST_DATABASE_URL` is set.

See the [implementation roadmap](docs/implementation-roadmap.md) for room retention, history, and the remaining course milestones.
