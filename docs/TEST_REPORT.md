# Test report

27 December 2026, on Windows 11 with Node.js 24.12 and Google Chrome 159.

The browser tests build the production files, serve the page at one address and run the production server at another, with a stand-in for the database at Upstash. Each player has a browser process of their own, acts through real key presses, clicks and touches, and has a separate network line that the tests can slow down or cut.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run test:e2e
```

## The 20 checks of the project brief

Two of them have changed since then, because the owner of the game chose something else: one full screen per player instead of a split screen (6), and a match that starts by itself instead of a start button for the host (4 and 5).

| # | Check | Result | What was tested |
| --- | --- | --- | --- |
| 1 | Player 1 creates a room | Passed | The page shows the same six-character code the server made |
| 2 | Player 2 joins with the code | Passed | A wrong code is refused first |
| 3 | Both players appear in the lobby | Passed | Names and places on both screens |
| 4 | Both players can ready up | Passed | Nothing starts while only one is ready, and ready can be taken back |
| 5 | The match starts when both are ready | Passed | By itself. Both begin within a few milliseconds, in the same arena |
| 6 | The camera works for both players | Passed | One undistorted view over the whole page in each browser. It shows the whole arena on a computer. On a small screen it follows its own player and ignores the other |
| 7 | Both players can move independently | Passed | Separately and at the same time |
| 8 | Both players can place bombs | Passed | At the same time |
| 9 | Bombs synchronize | Passed | Same bombs, places and times in both browsers |
| 10 | Explosions destroy the correct blocks | Passed | Compared with a second, separate calculation of the rules |
| 11 | Players receive correct damage | Passed | One hit costs one life, and a player in safety keeps all |
| 12 | Power-ups synchronize | Passed | Appears, is collected and disappears in both browsers |
| 13 | One player can win | Passed | Both see the same result |
| 14 | Simultaneous elimination is a draw | Passed | Both see "Draw!" |
| 15 | Disconnection is handled | Passed | The match pauses after 1.2 s of silence. A player who stays away forfeits |
| 16 | Reconnection works | Passed | After a lost signal, a broken connection and a page reload |
| 17 | Rematch works | Passed | Starts once both agree |
| 18 | The page works at its public address | Passed on this computer only | Built files at the root of an address, as on Vercel, and in a sub-folder, as on GitHub Pages. A clean copy was installed and built with exactly the commands from `vercel.json`. **Not yet tested on vercel.app** |
| 19 | The server works at its production address | Passed on this computer only | Clean install, build and start with the commands from `render.yaml`. **Not yet tested on Render** |
| 20 | The game works on phones | Passed in simulated phones | 390 × 760 and 760 × 360, played by touch. The controls never cover the arena. **Not yet tested on a real phone** |

## Characters and abilities

- Every ability does what its text says, starts no sooner than 5 seconds after the match does, and cannot be used again during its cooldown. The server decides that, and the page shows the same.
- An ability that would do nothing at the moment, such as a jump into a wall, is not used up.
- Every bot uses the ability of its character, and what it expects from it is what happens.

For the balance, equally good bots played 3,600 matches, 80 for each pair of characters, half with normal and half with hard bots. This is how many of its matches each character won:

| Character | Together | Normal bots | Hard bots |
| --- | --- | --- | --- |
| Panda | 54 % | 54 % | 55 % |
| Lion | 54 % | 58 % | 50 % |
| Cat | 53 % | 50 % | 55 % |
| Alien | 52 % | 54 % | 50 % |
| Gorilla | 52 % | 52 % | 52 % |
| Robot | 50 % | 45 % | 55 % |
| Dog | 48 % | 52 % | 44 % |
| Tiger | 47 % | 49 % | 46 % |
| Rhino | 45 % | 44 % | 47 % |
| Dragon | 44 % | 42 % | 46 % |

With this many matches, plus or minus 4 points is chance. All ten are between 44 and 54 %. Bots are not people, so this shows that no ability is far too strong or too weak, and not more. `npm.cmd run balance` repeats it.

## Bad connections

Two players played for 15 seconds while both lines were slow and uneven. One of them had 170 ms each way. The signal of the other one was gone about ten times, for up to 0.7 seconds each. The match never stopped, and in the end both pages showed the same arena, bombs, lives and positions.

- With about 150 ms to the server and back, and an uneven line, a key press shows after about 30 ms. The opponent never jumps by more than 0.06 tiles between two frames.
- A warning appears while the signal is weak, and the opponent sees who is having trouble.
- An ability that was going on when the line broke goes on afterwards, with the same cooldown.
- Without internet, the page says so and offers a way out. As soon as there is a connection again, it is used at once.
- A player who keeps losing connection cannot hold up the match forever: after 60 seconds of waiting in total, it waits only 5 seconds each time.

## Leaderboard and accounts

- A visitor who has the leaderboard open sees a match that has just ended, without doing anything. All three browsers show the same lines.
- The list is still there after the server has started anew, because it is in the database.
- Matches count while the database is out of order, and are written as soon as it is back.
- Nobody can send in a score, take over the account of someone else with their name, or find out the account of someone else.
- Matches of a browser against itself and against someone who leaves in the first 15 seconds do not count.
- Names appear as text, whatever they contain.
- The records of the browser itself stay after a reload, and solo matches count only there.

## Matches against a bot

- A match starts, pauses, ends and can be played again while the line to the server is cut. When the line is back, online play works again.
- The match also pauses when the player looks at another tab. After a pause there are two seconds to get ready.
- Every bot won all 10 matches against someone who stands still, and hardly ever burned itself. In matches between bots, the normal one beat the easy one at least 8 times out of 10, and the hard one won clearly more often than the normal one.
- The bot's forecast of all fires matched the simulation on every tile and at every step of 15 busy arenas.
- The bot does not know what is hidden in crates: in two arenas that differ only in that, it pressed the same keys until the first power-up appeared.

## Also tested

- 266 unit and network tests cover the rules, abilities, arenas, chain reactions, limits, forged messages, made-up addresses, the leaderboard, the camera and the bot. 61 checks ran in real browsers.
- A stranger who knows the room code cannot take the place of a disconnected player.
- Looking at another browser tab does not end the match. Opening the game in a second tab moves it there, and the first one can take it back.
- Quick match pairs two waiting players.
- Graphics become simpler on a slow computer.
- The volume can be changed on every screen. At 0 and when muted there is no sound at all, and the page remembers the choice.
- All screens and windows were measured at 30 page sizes from 320 × 568 to 2560 × 1300, with the longest names and texts. Nothing overlaps or leaves the page. On the two smallest phones, the numbers of a result scroll while its buttons stay in sight.

## Not tested

- The real addresses at Vercel, Render and Upstash, until the game is deployed. Afterwards the same browser tests can run against them:

  ```powershell
  $env:E2E_URL = "https://your-game.vercel.app/"; npm.cmd run test:e2e
  ```

- Real phones, and browsers other than Chrome.
- How the sound feels. Its levels were measured, but only a person can judge it.
- How strong the bots and how balanced the characters are with real people. So far, bots have only played each other.
