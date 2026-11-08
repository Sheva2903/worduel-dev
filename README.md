# Worduel

A Wordle-inspired mobile game with offline single-player and real-time multiplayer planned. Solo games use a bundled word list and randomly selected answers; multiplayer is simulated.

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

Try `CRANE` or `SLATE` for feedback. Join a simulated room with code `PLAY42`, or create one and use **Simulate a friend joining**. Solo has a random answer for each new game; the duel answer, opponent, and room are fixed demo data. Nicknames, game progress, and history last only until the app reloads.

The solo guess list is the five-letter subset of the [Letterpress word list](https://github.com/lorenbrichter/Words/tree/f4976d6a6d34beb431dec8d4b443a138f4dc8bee), normalized to uppercase. It is distributed under [CC0 1.0](https://github.com/lorenbrichter/Words/blob/f4976d6a6d34beb431dec8d4b443a138f4dc8bee/LICENSE). Solo answers come from the [original Wordle answer list](https://gist.github.com/cfreshman/a03ef2cba789d8cf00c08f767e0fad7b/c46f451920d5cf6326d550fb2d6abb1642717852), also normalized to uppercase. The bundled dictionary version is `letterpress-f4976d6-cfreshman-c46f451-1`.

See [Prototype walkthrough](docs/prototype-walkthrough.md) for sample games and steps to reach each screen.

To run the server separately:

```sh
npm run server
```

The server listens on port 3000 by default (`PORT` overrides it); `GET /health` returns its status. `npm run typecheck` checks the workspaces, and `npm run build:server` builds the server for `npm run start --workspace @worduel/server`.

The report's architecture also specifies Neon PostgreSQL, Expo SQLite, and SecureStore; these integrations will be added with the features that need them.
