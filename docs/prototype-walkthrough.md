# App walkthrough

Start from the repository root with `npm run mobile`. Press `w` for the browser preview, or open the QR code in a compatible Expo Go app. Solo play does not require the server; follow the multiplayer setup in the [README](../README.md#try-the-multiplayer-lobby) before using the lobby.

Solo games choose a random answer. The nickname, active solo game, and completed solo journal persist across restarts on the device (or in browser local storage for the web preview). A fresh installation starts with an empty journal. The lobby connects two real players, but matches are not implemented yet.

| Screen or state | Steps |
| --- | --- |
| Empty journal | On a fresh installation, open **Your puzzle journal**. |
| Solo feedback | Select **Play solo**, enter `CRANE`, then press **ENTER**. Select **View letter feedback** for text descriptions. |
| Solo win | Guess the selected word in six attempts. The result can be opened in the journal. |
| Solo loss | Submit six valid guesses without finding the answer. |
| Resume solo | Start a solo game, submit a guess and enter some letters. Close and reopen the app, then choose **Continue solo**. Both the guess and unfinished row should be restored. |
| Persistent journal | Complete a solo game, close and reopen the app, then open **Your puzzle journal** and inspect the completed game. |
| Create a room | With the server running, choose **Play with a friend** → **Create a room**. Share the displayed code with the second player. |
| Join a room | On a second device, choose **Play with a friend**, enter the displayed code, and select **Join room**. Both phones should show both nicknames. |
| Ready states | Select **I’m ready** on each phone. Both screens should update and say the match is coming next. Select **Cancel ready** to undo readiness. |
| Room errors | Join a nonexistent code, or try to join a room that already has two players, to see the appropriate error. |
| Leave or disconnect | Leave the room or disconnect one phone. The other phone should return to waiting and its ready status should reset. |
| Profile | Select the player name on the home screen, change the nickname, and save. Restart the app to verify it remains. |

Run game and storage checks with `npm run test --workspace @worduel/mobile`, server lobby tests with `npm run test --workspace @worduel/server`, and workspace TypeScript checks with `npm run typecheck`.
