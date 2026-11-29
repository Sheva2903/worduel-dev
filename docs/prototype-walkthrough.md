# Mobile preview walkthrough

Run `npm run mobile` from the repository root. Press `w` for the browser preview, or open the QR code in Expo Go. The preview works without a server; see the [README](../README.md#run-the-backend-locally) to run the real duel with scripted clients.

| Screen or state | Steps |
| --- | --- |
| Empty journal | On a fresh installation, open **Your puzzle journal**. |
| Solo feedback | Select **Play solo**, enter `CRANE`, then press **ENTER**. Select **View letter feedback** for text descriptions. |
| Solo win or loss | Solve the randomly selected word, or submit six valid guesses without solving. Open the completed result in the journal. |
| Resume solo | Submit a guess and enter some letters, then close and reopen the app. **Continue solo** restores the guess and unfinished row. |
| Persistent journal | Complete a solo game, reopen the app, and inspect the completed game in the journal. |
| Lobby mock | Select **Play with a friend** → **Create a room**, or join with `DEMO42`. The opponent is simulated and toggling Ready does not start a network match. |
| Profile | Select the player name on Home, change the nickname, and save. Restart the app to verify it remains. |
