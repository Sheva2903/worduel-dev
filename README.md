# Worduel

A Wordle-inspired mobile game with offline single-player and a real-time two-player lobby. Solo games use a bundled word list and randomly selected answers; multiplayer matches are not implemented yet.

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

Scan the QR code with Expo Go on your phone, or press `a` for an Android emulator or `w` for a browser preview. The phone and computer normally need to be on the same network. Solo play does not require the server.

Try `CRANE` or `SLATE` for feedback. Solo has a random answer for each new game. The nickname, active solo game (including partially entered letters), and completed solo journal are saved on the device and restored after restarting the app. Android and iOS use Expo SQLite; the browser preview uses local storage. Clearing app or browser storage removes this data.

The multiplayer lobby supports two real players. Run the server and configure its address as shown below. Both players can join a room and synchronize readiness; the match itself is not available yet.

The solo guess list is the five-letter subset of the [Letterpress word list](https://github.com/lorenbrichter/Words/tree/f4976d6a6d34beb431dec8d4b443a138f4dc8bee), normalized to uppercase. It is distributed under [CC0 1.0](https://github.com/lorenbrichter/Words/blob/f4976d6a6d34beb431dec8d4b443a138f4dc8bee/LICENSE). Solo answers come from the [original Wordle answer list](https://gist.github.com/cfreshman/a03ef2cba789d8cf00c08f767e0fad7b/c46f451920d5cf6326d550fb2d6abb1642717852), also normalized to uppercase. The bundled dictionary version is `letterpress-f4976d6-cfreshman-c46f451-1`.

See [Prototype walkthrough](docs/prototype-walkthrough.md) for sample games and steps to reach each screen.

### Try the multiplayer lobby

1. Connect the laptop and both phones to the same Wi-Fi. Run `ipconfig` in PowerShell and find the laptop's Wi-Fi IPv4 address, for example `192.168.1.10`.
2. In one terminal at the repository root, run `npm run server`. Leave it running.
3. In another PowerShell terminal at the repository root, set the address below to your laptop's actual IP, then start Expo:

   ```powershell
   $env:EXPO_PUBLIC_SERVER_URL = 'http://192.168.1.10:3000'
   npm run mobile
   ```

4. Open the project in Expo Go on both phones. Create a room on one phone and join using its code on the other. Both players can toggle readiness; a match cannot start yet.

The address is public app configuration, not a secret. Use your laptop's IP, not `localhost`, on phones; restart Expo after changing it. If a phone cannot connect, check the IP, server, Windows firewall, and whether the Wi-Fi permits devices to communicate. Rooms are kept in server memory and disappear when the server stops. The local connection is unencrypted, and room codes are not secure authentication; do not expose this demo server publicly.

The server listens on port 3000 by default (`PORT` overrides it); `GET /health` returns its status. Run `npm run test --workspace @worduel/server` for lobby integration tests, `npm run typecheck` for the workspaces, and `npm run build:server` to build the server.

Expo SQLite stores solo data locally on Android and iOS. The report's architecture also specifies Neon PostgreSQL and SecureStore; those integrations will be added with the features that need them.
