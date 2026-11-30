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

## Live lobby on two native app instances

Start PostgreSQL and apply the migrations using the [backend setup](../README.md#run-the-backend-locally). In the server terminal, set `HOST` before starting the server so it accepts requests from your development network:

```powershell
$env:HOST = '0.0.0.0'
npm run server
```

Connect both phones to the same private Wi-Fi as the development machine. In a second terminal, replace `192.168.1.10` with the machine's LAN IPv4 address and start Expo:

```powershell
$env:EXPO_PUBLIC_WORDUEL_SERVER_URL = 'http://192.168.1.10:3000'
npm run mobile
```

Open the Expo QR code on both devices. If a device cannot connect, open the configured URL with `/health` appended in its browser and check the host address and private-network firewall if it fails. Android Studio emulators can use `http://10.0.2.2:3000` instead. The browser preview and native preview without the server URL use the mock lobby. Use the HTTP setup only on a trusted development network.

1. Give the devices different nicknames. On device A, create a room and note the code. On device B, try an invalid code, then join A's room. Both screens should show the same nicknames.
2. Have B leave. A should see a free seat, and B should be able to rejoin the same code. Have A leave next. B should see the closure message and return to the create/join screen. Each device should be able to create a fresh room after leaving the previous one.
3. Leave the rooms before restarting the app. Reopen it, edit A's nickname, and create or join a room again. The other device should see the new nickname. On a fresh local database with only those two test devices, `docker compose exec -T db psql -U worduel -d worduel -c 'SELECT count(*) FROM guests;'` should still return `2` after the restart and rename.
4. Stop the backend, relaunch the app, then start and resume a solo game.

### Complete a duel by solving and by timeout

1. With the backend running, create and join a fresh room. Set A to Ready and verify both phones stay in the lobby. Set B to Ready and verify both open the duel with close to five minutes remaining.
2. Submit `ZZZZZ` on A. The server should reject it and leave the first row available. Submit a valid guess such as `CRANE`. If the duel is still active, B should see the five tile marks with hidden letters.
3. To guarantee a solve during local testing, read the target for the active room with `docker compose exec -T db psql -U worduel -d worduel -c "SELECT m.target FROM matches m JOIN rooms r ON r.id = m.room_id WHERE r.code = 'ABC123';"`. Replace `ABC123` with the room code. Submit the target on A. A should see a win and B should see a loss. Return Home on both phones.
4. Create another room and Ready both phones. Keep both duel screens open and submit no guesses. At zero both should see a draw with the deadline explanation. Return Home and verify either player can create a fresh room.

### Verify reconnect and forfeits

1. Start a fresh duel, submit a valid guess on A, then disconnect A from Wi-Fi. When B shows A is reconnecting, restore A’s network within 30 seconds. Verify A’s accepted guess and the shared deadline survive and that A can guess again.
2. Disconnect A again and wait past the reconnect window. B should see a win by forfeit. On reconnect, A should see the corresponding loss.
3. In a fresh lobby, disconnect the guest for longer than the grace period. The host should see the seat become available. Repeat with the host disconnecting and verify that the guest returns to the room entry screen.
