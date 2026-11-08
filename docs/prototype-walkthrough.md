# Prototype walkthrough

Start from the repository root with `npm run mobile`. Press `w` for the browser preview, or open the QR code in a compatible Expo Go app. The server is not required.

Solo games choose a random answer. The simulated duel answer is **APPLE**. Data stays in memory: reloading restores the two sample wins and clears games played during the session. Multiplayer, the opponent, and the room are simulated.

| Screen or state | Steps |
| --- | --- |
| Populated journal | Open **Your puzzle journal**. It starts with two example wins: a solo game and a duel. Tap either entry to inspect its guesses and answer. |
| Empty journal | Start the prototype with `EXPO_PUBLIC_EMPTY_JOURNAL=1` as shown below, then open the journal. |
| Solo feedback | Select **Play solo**, enter `CRANE`, then press **ENTER**. Select **View letter feedback** for text descriptions. |
| Solo win | Guess the selected word in six attempts. The result can be opened in the journal. |
| Solo loss | Submit six valid guesses without finding the answer. |
| Resume solo | Start a solo game, enter some letters, and go back. Choose **Continue solo** on the home screen. |
| Create a duel | Choose **Play with a friend** → **Create a room** → **Simulate a friend joining** → **Simulate friend ready** → **I’m ready**. Enter `APPLE` for a win. |
| Join a duel | Choose **Play with a friend**, enter `PLAY42`, and select **Join room**. Simulate the friend's ready state and select **I’m ready**. |
| Room errors | In the join screen, use `FULL42` for a full-room error or any other code for a not-found error. |
| Simulated draw | In a duel, submit `CRANE` six times and select **Finish match**. |
| Profile | Select the player name on the home screen, change the nickname, and save. |

To start with an empty journal in PowerShell, stop the running prototype, then run:

```powershell
$env:EXPO_PUBLIC_EMPTY_JOURNAL = '1'
npm run mobile
```

To restore the example games, stop the prototype, run `Remove-Item Env:EXPO_PUBLIC_EMPTY_JOURNAL`, and start it again with `npm run mobile`.

Run the small game and sample-data checks with `npm run test --workspace @worduel/mobile`. Run workspace TypeScript checks with `npm run typecheck`.
