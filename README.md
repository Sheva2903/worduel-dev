# Worduel

A Wordle-inspired mobile game with offline single-player and real-time multiplayer planned. The mobile app currently contains a clickable phase 1 prototype with simulated multiplayer and a small demo word list.

- `apps/mobile` — Expo / React Native app
- `apps/server` — Node.js / Socket.IO server
- `packages/shared` — TypeScript types shared by the app and server
- `docs` — project documentation

## Getting started

Install Node.js 24.3 or later within the Node 24 series and npm, then run from the repository root:

```sh
npm install
npm run mobile
```

Scan the QR code with Expo Go on your phone, or press `a` for an Android emulator or `w` for a browser preview. The phone and computer normally need to be on the same network. The prototype does not require the server.

In the demo, try `CRANE` or `SLATE` for feedback. Join a simulated room with code `PLAY42`, or create one and use **Simulate a friend joining**. The answer, opponent, and room are fixed demo data; nicknames, game progress, and history last only until the app reloads. This is a UI prototype, not the final dictionary, multiplayer, or persistence implementation.

See [Prototype walkthrough](docs/prototype-walkthrough.md) for sample games and steps to reach each screen.

To run the server separately:

```sh
npm run server
```

The server listens on port 3000 by default (`PORT` overrides it); `GET /health` returns its status. `npm run typecheck` checks the workspaces, and `npm run build:server` builds the server for `npm run start --workspace @worduel/server`.

The report's architecture also specifies Neon PostgreSQL, Expo SQLite, and SecureStore; these integrations will be added with the features that need them.
