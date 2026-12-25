# Test report

26 December 2026, on Windows 11 with Node.js 24.12 and Google Chrome 154.

The browser tests build the production files, serve the page from a sub-folder at one address and run the production server at another. Each player has a browser process of their own, acts through real key presses, clicks and touches, and has a separate network line that the tests can slow down or cut.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run test:e2e
```

## The 20 checks of the project brief

| # | Check | Result | What was tested |
| --- | --- | --- | --- |
| 1 | Player 1 creates a room | Passed | The page shows the same six-character code the server made |
| 2 | Player 2 joins with the code | Passed | A wrong code is refused first |
| 3 | Both players appear in the lobby | Passed | Names and places on both screens |
| 4 | Both players can ready up | Passed | The host cannot start before both are ready, the guest cannot start at all |
| 5 | The host can start the match | Passed | Both begin within a few milliseconds, in the same arena |
| 6 | Both split-screen cameras work | Passed | Two equal, undistorted views in both browsers. Each follows its own player and ignores the other |
| 7 | Both players can move independently | Passed | Separately and at the same time |
| 8 | Both players can place bombs | Passed | At the same time |
| 9 | Bombs synchronize | Passed | Same bombs, places and times in both browsers |
| 10 | Explosions destroy the correct blocks | Passed | Compared with a second, separate calculation of the rules |
| 11 | Players receive correct damage | Passed | One hit costs one life, and a player in safety keeps all |
| 12 | Power-ups synchronize | Passed | Appears, is collected and disappears in both browsers |
| 13 | One player can win | Passed | Both see the same result |
| 14 | Simultaneous elimination is a draw | Passed | Both see "Draw!" |
| 15 | Disconnection is handled | Passed | The match pauses after 2.5 s of silence. A player who stays away forfeits |
| 16 | Reconnection works | Passed | After a lost signal, a broken connection and a page reload |
| 17 | Rematch works | Passed | Starts once both agree |
| 18 | The page works on GitHub Pages | Passed on this computer only | Built files under `/bomberwaks/`, no missing file. **Not yet tested on github.io** |
| 19 | The server works at its production address | Passed on this computer only | Clean install, build and start with the commands from `render.yaml`. **Not yet tested on Render** |
| 20 | The game works on phones | Passed in simulated phones | 390 × 844 and sideways, played by touch. **Not yet tested on a real phone** |

## Also tested

- 101 unit and network tests cover the rules, arenas, chain reactions, limits, forged messages and made-up addresses.
- With 100 to 150 ms to the server and an uneven connection, a key press shows after about 30 ms. The opponent never jumps by more than 0.06 tiles between two frames.
- A stranger who knows the room code cannot take the place of a disconnected player.
- Looking at another browser tab does not end the match. Opening the game in a second tab moves it there, and the first one can take it back.
- Quick match pairs two waiting players.
- Graphics become simpler on a slow computer, and sound can be muted.
- A whole match was played through the computer's Wi-Fi address with `npm.cmd run dev`.
- Two pages at 1600 × 900 on one laptop ran at 60 frames per second. One player receives about 3 KB per second.

## Not tested

- The two real addresses, until the game is deployed. Afterwards the same browser tests can run against them:

  ```powershell
  $env:E2E_URL = "https://wakitv.github.io/bomberwaks/"; npm.cmd run test:e2e
  ```

- Real phones, and browsers other than Chrome.
- How the sound feels. Its levels were measured, but only a person can judge it.
