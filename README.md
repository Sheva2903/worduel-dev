# Worduel

Worduel is an Expo word game with offline solo play and live two-player duels. The backend runs on Render and uses Neon Postgres.

## Run the app

Use Node.js 24.3 or later. From the repository root, install dependencies and start Expo:

```powershell
npm ci
npm run mobile
```

Open the QR code in Expo Go on a native device. For live duels, create `apps/mobile/.env.local` before starting Expo:

```dotenv
EXPO_PUBLIC_WORDUEL_SERVER_URL=https://<your-render-service>.onrender.com
```

Restart Expo after changing this file. Open the app on two native devices using the same backend to play a live duel. Solo games are saved locally, and the journal syncs results through the backend.

The URL is public app configuration, not a secret. Do not put database credentials in an `EXPO_PUBLIC_` variable.

## Neon and Render

To set up the backend:

1. Create a [Neon Postgres](https://neon.com/docs/connect/connection-pooling) database and obtain its pooled and direct connection strings.
2. In Render, create a [Blueprint](https://render.com/docs/blueprint-spec) from this repository's `render.yaml`. Set `DATABASE_URL` to the pooled connection string and `DATABASE_URL_UNPOOLED` to the direct connection string. For an existing service, add or update these variables in its Render environment settings.
3. Deploy the latest server code. Render builds the server and applies migrations on startup. Check `https://<your-service>.onrender.com/health`, then set the mobile URL to that service.

Keep the connection strings private and use the same Neon database for both variables.

## Run the backend locally

For Neon, link the intended project and branch with the Neon CLI, then pull its environment variables. Check the branch before applying migrations: these commands change that database.

```powershell
neon env pull
npm run build
node --env-file=.env.local apps/server/dist/migrate.js
node --env-file=.env.local apps/server/dist/index.js
```

The server listens on `127.0.0.1:3000` by default. `GET /health` checks its database connection. To run a local PostgreSQL database with Docker instead, see the [local walkthrough](docs/prototype-walkthrough.md#live-lobby-on-two-native-app-instances).

## Checks and release

```powershell
npm run typecheck
npm run build
npm run test --workspace @worduel/mobile
npm run test --workspace @worduel/server
```

Set `TEST_DATABASE_URL` to a test PostgreSQL database to run the server integration tests; without it, database-backed tests are skipped. The tests create a temporary schema.

For an Android APK, configure `EXPO_PUBLIC_WORDUEL_SERVER_URL` in the EAS `preview` environment, then run `npx eas-cli build --platform android --profile preview` from `apps/mobile` using an account with access to the configured Expo project. See the [release checklist](docs/phase-2-handoff.md).

Guess words use the five-letter subset of the [Letterpress word list](https://github.com/lorenbrichter/Words/tree/f4976d6a6d34beb431dec8d4b443a138f4dc8bee) ([CC0](https://github.com/lorenbrichter/Words/blob/f4976d6a6d34beb431dec8d4b443a138f4dc8bee/LICENSE)); answers use the [original Wordle answer list](https://gist.github.com/cfreshman/a03ef2cba789d8cf00c08f767e0fad7b/c46f451920d5cf6326d550fb2d6abb1642717852).
