# Test report

27 to 29 December 2026, on Windows 11 with Node.js 24.12 and Google Chrome 159.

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
| 5 | The match starts when both are ready | Passed | By itself. Both begin within a few milliseconds, in the same arena and at the same place |
| 6 | The camera works for both players | Passed | One undistorted view over the whole page in each browser. From above, it shows the whole arena on a computer. On a small screen it follows its own player and ignores the other. The first person view has checks of its own, see below |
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
| 17 | Rematch works | Passed | Starts once both agree, at another place. Without an answer, both are back in the main menu after 15 seconds |
| 18 | The page works at its public address | Passed on this computer only | Built files at the root of an address, as on Vercel, and in a sub-folder, as on GitHub Pages. A clean copy was installed and built with exactly the commands from `vercel.json`. **Not yet tested on vercel.app** |
| 19 | The server works at its production address | Passed on this computer only | Clean install, build and start with the commands from `render.yaml`. **Not yet tested on Render** |
| 20 | The game works on phones | Passed in simulated phones | 390 × 760 and 760 × 360, played by touch. The controls never cover the arena. **Not yet tested on a real phone** |

## Characters and abilities

- Every ability does what its text says, starts no sooner than 5 seconds after the match does, and cannot be used again during its cooldown. The server decides that, and the page shows the same.
- An ability that would do nothing at the moment, such as a jump into a wall, is not used up.
- Every bot uses the ability of its character, and what it expects from it is what happens.

For the balance, equally good bots played 3,600 matches for two, 80 for each pair of characters, half with normal and half with hard bots. This is how many of its matches each character won:

| Character | Together | Normal bots | Hard bots |
| --- | --- | --- | --- |
| Panda | 54 % | 51 % | 57 % |
| Cat | 54 % | 56 % | 52 % |
| Alien | 52 % | 55 % | 49 % |
| Dragon | 51 % | 46 % | 55 % |
| Lion | 50 % | 54 % | 47 % |
| Robot | 50 % | 50 % | 50 % |
| Gorilla | 49 % | 47 % | 51 % |
| Rhino | 48 % | 47 % | 48 % |
| Tiger | 47 % | 45 % | 48 % |
| Dog | 45 % | 48 % | 42 % |

With this many matches, plus or minus 4 points is chance. All ten are between 45 and 54 %. These matches were played with the specials of all three places. Bots are not people, so this shows that no ability is far too strong or too weak, and not more. The balance of 1 vs 3 was not measured. `npm.cmd run balance` repeats the test.

## Controls

- A turn works wherever it is pressed. The test runs along a row of pillars, lets go of the old direction at 37 different moments, and presses the turn at once or 50 ms later. Before, 24 of these 74 turns ended at a wall. Now none does.
- Nobody is led on along a wall where there is no turn.
- A key that is already down when the match begins or a menu closes counts as soon as it repeats.
- On a touch screen, the stick comes to the thumb wherever it lands on the left, also on the arena. This was tried upright and sideways, with a simulated touch screen.

## How strength looks

- Both kinds of armor were looked at on all ten characters, from the front, from behind and from above, and green and blue fire in real matches.
- In 40 matches of each mode between bots of the level that people meet, about 90 % of the players had green fire at the end, 34 % (1 vs 1) and 47 % (1 vs 3) had blue fire, nearly all wore armor, and 55 % and 68 % had golden armor with a shield.

## Bad connections

Two players played for 15 seconds while both lines were slow and uneven. One of them had 170 ms each way. The signal of the other one was gone about ten times, for up to 0.7 seconds each. The match never stopped, and in the end both pages showed the same arena, bombs, lives and positions.

- With about 150 ms to the server and back, and an uneven line, a key press shows after about 30 ms. The opponent never jumps by more than 0.06 tiles between two frames.
- After a gap in the line, the opponent catches up at no more than twice their speed instead of jumping. Only after more than a second do they appear at their new position at once.
- Short gaps hardly show. This was measured with the real client and the real rules on imitated lines, for 4 minutes each, with an opponent who never stands still. On a perfect line, the first two numbers are 1.4 % and 0.1 % because of the turns.

  | Line | Opponent stands still | Opponent rushes | Inputs wait at the server |
  | --- | --- | --- | --- |
  | Phone signal, 110 ms with short gaps | 4.7 % before, 2.1 % now | 3.6 % before, 1.2 % now | 76 ms before, 35 ms now |
  | Weak signal, 200 ms with gaps up to 0.6 s | 8.6 % before, 4.3 % now | 6.7 % before, 2.1 % now | 117 ms before, 58 ms now |

- With gaps of up to a second, our own player was pulled back 11 times a minute before, and once now.
- On 2026-12-28, a match of 25 seconds with three bots on the public server had a ping of 80 ms from the Philippines, between 70 and 92 ms. No two snapshots were more than 89 ms apart.
- A warning appears while the signal is weak, and the opponent sees who is having trouble.
- An ability that was going on when the line broke goes on afterwards, with the same cooldown.
- Without internet, the page says so and offers a way out. As soon as there is a connection again, it is used at once.
- A player who keeps losing connection cannot hold up the match forever: after 60 seconds of waiting in total, it waits only 5 seconds each time.

## Leaderboard and accounts

- A visitor who has the leaderboard open sees a match that has just ended, without doing anything. All three browsers show the same lines.
- The score of every match is added to the player's total, also after a defeat and in a rematch. Totals of up to seven digits and more fit on screens from 320 pixels.
- The list is still there after the server has started anew, because it is in the database.
- Matches count while the database is out of order, and are written as soon as it is back.
- Nobody can send in a score, take over the account of someone else with their name, or find out the account of someone else.
- Matches of a browser against itself and against someone who leaves in the first 15 seconds do not count.
- Names appear as text, whatever they contain.
- The records of the browser itself stay after a reload.
- Matches for two and for four have separate lists, in the browser as well as for everyone.
- The list shows the best 100. Whoever is further down sees their own line below it.

## Quick match and bots

- Whoever is online and not playing is invited when someone searches. The invitation goes away after 10 seconds, when the search ends, or with "Not now". After "Accept", the match begins without "Ready", about 4 seconds later with the countdown. Of two who accept at the same moment, one gets the place. Tried in two browsers, also from the lobby, with a window open, and at the size of a phone.

These browser tests use a server that brings bots after 3 seconds to someone who is all alone, and otherwise offers them after 4 and lets them join after 11. A unit test makes sure that the real values are 10, 15 and 30.

- Whoever finds nobody is asked whether to play with a bot. With "Yes", the match begins at once. With "No", the search goes on, and a bot joins by itself when the time is up.
- When nobody else has the game open, a bot joins without a question. When someone opens the game during the search, it goes on as usual, and when they leave again, the bot comes at once.
- Two people who look for a 1 vs 3 match get into the same room, and two bots take the other places.
- A bot has a name with four digits. It walks, places bombs, uses its ability and always wants a rematch.
- Matches against bots count, and the bots are on the leaderboard as well.
- The bots people meet are easy. A stand-in for someone who plays now and then, a slow bot that makes mistakes, won 74 % of 120 matches for two against them and lost 15 %. In 120 matches against three of them it won 53 %. Against the bots before, it won 23 % and 7 % of 30. These are not real people.
- Twenty bots are ready, two for each character, and they take turns. In 100 matches, one after the other, each of them played five times, and nobody played again before everyone had their turn. The database keeps the count when the server starts again. With all twenty in a room, new ones are made. No bot is ever in two rooms.
- A bot does not know what is hidden in crates: in two arenas that differ only in that, it pressed the same keys until the first power-up appeared.
- The forecast of all fires that bots use matched the simulation on every tile and at every step of many busy arenas.

## 1 vs 3

- A private room has four places, and nothing starts before all four people are there and ready.
- Everyone starts in a corner of their own, and all browsers show the same match.
- Whoever is out watches the others. When only bots are left, the match ends, and everyone has a place from first to fourth.
- On the test computer, a match with four players runs at 60 frames per second at 1920 × 970, as a match for two does.

## The three places

- Lantern Island, Sunny Beach and Frosty Peak all came up in matches of both modes, and were looked at in pictures.
- In 50 matches in a row, every place came up, and never the same one twice in a row.
- Nothing that drifts through the air comes between the camera and the arena. A unit test follows every cloud, lantern, balloon and snowflake for half an hour in all three places.
- Every place has its special in both modes. In 60 arenas of each layout and place, it was the same for everyone, never close to a start, and no tunnel was blocked by a wall or a crate.
- Tunnels work in all four directions, also for a charging rhino. They let no fire through, and a bomb at the other end closes them.
- Ice makes everyone 1.5 times as fast, and water 0.7 times. Fire stops at the first water, but hurts whoever stands in it.
- After minutes of random walking over a slow and uneven line, the page and the server agreed on every position at all three places. Nobody was ever seen gliding across the arena instead of passing through a tunnel.
- Bots know how long the way takes on ice, in water and through a tunnel, and get out of a trap through a tunnel.
- The first match at a new place stops the picture for up to 0.2 seconds at the beginning of the countdown, while the place is built. With two games running at once on the same computer, it was up to 1.2 seconds.

## First person

This view is for whoever chooses it, with V, the button with the eye, or in Settings. People start with the view from above, and the 20 checks run with it.

- Seven checks in real browsers: the camera is at the player's head and looks along the open floor, forward is where they look, back does not turn them around, left and right turn once for each press, dragging looks around with a mouse and with a finger, the stick of a phone steers the same way, a hit shows at the edge of the picture, V and the button change the view, the name of a new power-up appears in large letters, and the end shows both players.
- The first version was hard to control, as the owner of the game found out by playing it. Pressing a turn early made the player face the wall, the openings at both sides were outside the picture, and backing around a corner led back to the bomb. Now a turn may be pressed early or late. A test walks along a row of pillars and presses the turn at 40 different moments in three ways, and every one of these 120 turns works, without a look at a wall. This is a test of the logic. Whether it feels easy can only be judged by people.
- Pictures of all three places were looked at on a computer and on phones, upright and sideways, and the faces before the match and the large words at six page sizes.
- With the processor slowed down to a quarter, as a stand-in for a weak phone, two runs of 1 vs 3 reached 21 and 24 frames per second in first person, and 35 and 23 from above. The results differ too much from run to run to tell the views apart. First person draws fewer objects per frame.

## The look

- Surfaces, light, fire, smoke and the farewell of whoever is out were compared in pictures with how they were before, at the same moments of the same match, in all three places. The four colours of fire can still be told apart.
- Drawing the same frames on the graphics card of the test computer took as long as before with low graphics. With medium and high graphics it took about a fifth to a third longer. Other programs were running, so these numbers are rough.
- With the processor slowed down to a quarter, 1 vs 3 ran at 4 to 9 frames per second while other programs kept the computer busy. The version before was measured in turn with this one, at 12 and 16 frames against 8 and 9. After that, close-up detail and the shade on the floor were made cheaper, but this test was not repeated. A real phone was not measured.
- The animals were modelled anew on 29 December: round bodies with fur, hide or scales, wet eyes and noses, and armor that fits each of them. All ten were looked at from the front, from behind, from above, and in both kinds of armor. They still walk on two legs and wear clothes. A test checks that every one stands on the floor, has no broken surface, and can be dressed.
- Compared with the version before, frames take about as long with low graphics, a little longer with high graphics, and about 40 percent longer with medium graphics (11 to 12 ms, before 8). Other programs were running, so these numbers are rough.
- With the processor slowed down to a quarter, as a stand-in for a weak phone, 1 vs 3 ran at 58 frames per second in one measurement. The graphics card was that of the test computer. A real phone was not measured.
- Modelling all ten characters takes about 1.2 seconds on the test computer. It happens bit by bit in the menu and during the countdown.
- At first the new characters kept the page from answering for about 4.5 seconds after it was opened, before 2.7. Now it is 2.3 to 3.0 seconds again. With the processor slowed down to a quarter it is 5.8 seconds, before 3.3, but in many short pieces, and the longest one is about as long as before.

## What is going on in the arena

- The floor shows which tiles will burn. A test compares these marks with the real explosion: the same tiles, none more and none less. Bombs in the fire of another one are marked for the moment of the first.
- Pictures from all three places were looked at for what might be mistaken for something else. The ornaments on walls and crates are gone, and the faces on the starting tiles fade after a few seconds.

## Names, characters and accounts

- A name and a character are asked about once, and neither the menu nor the lobby offers to change them afterwards. "Not yet" leaves everything as it was.
- Three people can have accounts in one browser and take turns. There is no way to a fourth one, also not with more windows. Those who had more before keep them.
- These rules are kept by the page. The server does not enforce them.

## Also tested

- 433 unit and network tests cover the rules, abilities, arenas, chain reactions, limits, forged messages, made-up addresses, the leaderboard, the camera, the steering, the automatic graphics and the bots. 83 checks ran in real browsers.
- A stranger who knows the room code cannot take the place of a disconnected player.
- Looking at another browser tab does not end the match. Opening the game in a second tab moves it there, and the first one can take it back.
- Quick match pairs two waiting players.
- Graphics become simpler on a slow computer, however slow it is, and stay simple there.
- With the processor slowed down to a quarter, as a stand-in for a weak phone, 1 vs 3 ran at 15 to 38 frames per second. The results differ a lot from run to run, because other programs were running. A real phone was not measured.
- The buttons to X and Telegram open a new tab, and the game stays where it is. A button without an address does not appear. These tests use made-up addresses. The two in `client/src/links.ts` were opened by hand, and both lead to the right page.
- The volume can be changed on every screen. At 0 and when muted there is no sound at all, and the page remembers the choice.
- All screens and windows were measured at 30 page sizes from 320 × 568 to 2560 × 1300, with the longest names and texts. Nothing overlaps or leaves the page. On the smallest phones, the numbers of a result scroll while its buttons stay in sight. At 320 × 568, the note on an empty place in a room for four fills almost its whole field.

## Not tested

- The real addresses at Vercel, Render and Upstash, until the game is deployed. Afterwards the same browser tests can run against them:

  ```powershell
  $env:E2E_URL = "https://your-game.vercel.app/"; npm.cmd run test:e2e
  ```

- The visitor count of Vercel. The script is in the page when Vercel builds it and in no other build, but only a real deployment can show the numbers.
- Real phones, and browsers other than Chrome.
- How the sound feels. Its levels were measured, but only a person can judge it.
- How strong the bots and how balanced the characters are with real people. So far, bots have only played each other.
