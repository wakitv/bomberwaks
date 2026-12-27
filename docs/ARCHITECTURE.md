# Architecture

How Bomberwaks works inside, for whoever changes it next. To run or deploy it, see the [README](../README.md).

## Who decides what

| Folder | Job |
| --- | --- |
| `shared/` | Rules, grid, message types and the simulation of a match. Server and page import the same source, so they cannot disagree. |
| `server/` | Decides everything that happens in an online match. |
| `client/` | Sends key presses and draws what the server reports. It also runs matches against a bot. |
| `e2e/` | Plays the finished game in real browsers. |

In an online match, the page never sends a position, a hit or a result. It sends which keys are down, and the server works out the rest.

## One step of a match

The server plays 30 steps per second (`TickLoop.ts`). `GameSimulation.step()` in `shared/src/simulation` does one of them:

1. Old blasts go out.
2. Each player moves by their next input. Bombs are placed and abilities are used here too.
3. Players pick up power-ups.
4. Bombs that are due explode. A blast sets off every bomb it reaches in the same step, and each bomb explodes once.
5. Crates that broke reveal their power-ups.
6. Players inside a blast lose a life.
7. The match ends if someone has no lives left. If the other player goes out within 200 ms, it is a draw.

The simulation knows nothing about sockets or real time. Its clock counts steps, so a match can stand still during a pause and can be tested without waiting.

## Characters and abilities

All ten characters walk at the same speed and have the same lives. Only the ability differs. `AbilitySystem.ts` carries it out, and every number is in `shared/src/rules.ts`: how long it lasts, how far it reaches and when it can be used again. The texts in the page (`client/src/ui/cast.ts`) take their numbers from there.

Four rules keep the abilities fair:

- Nothing takes a life without a warning. The dragon breathes in before there is fire, and a thrown bomb still has a fuse.
- An ability that helps more has a longer cooldown.
- Nobody can use one in the first 5 seconds.
- An ability that would do nothing at the moment is not used up.

`npm run balance` lets bots play every character against every other one and shows who wins how often. The cooldowns were chosen that way. After changing a number, run it again. The [test report](TEST_REPORT.md) has the latest table.

To add a character, add its ID to `CHARACTERS`, its ability to `AbilitySystem.ts` and `rules.ts`, its body to `client/src/game/characters`, its texts to `cast.ts`, and what bots do with it to `client/src/solo/tricks.ts`. The compiler points out what is missing.

## Over the network

- **Page to server:** one numbered input per step, with the direction keys, the bomb button and the ability button.
- **Server to page:** one snapshot per step, with both positions and the number of the last input used. What happened (a bomb, an explosion, a hit) travels as events, which always arrive. Snapshots without events may be skipped on a slow connection.
- **Your own player** moves at once. The page runs the same movement code as the server. When a snapshot arrives, it starts from there and replays the inputs the server has not used yet (`MatchClient.ts`).
- **The opponent** is drawn slightly in the past, between two snapshots. The more unevenly snapshots arrive, the longer that delay (`Timeline.ts`).
- **Cheating by speed** does not work: the server uses one input per step on average, however many arrive (`PlayerSystem.ts`).

## Rooms and lost connections

A room moves from `lobby` to `countdown` as soon as both players are ready, and then to `playing`. It may switch between `playing` and `paused`, and ends in `results`. From there it goes to a rematch or back to the lobby (`GameRoom.ts`).

| What happens | What the server does |
| --- | --- |
| Inputs arrive late or in bursts | Makes up for the last half second. The player catches up instead of being pulled back |
| Nothing heard from a player for up to 1.2 s in a match | Goes on. The player stands still |
| Nothing heard for longer, or the connection breaks | Pauses the match and tells the opponent |
| The player returns within 20 s | Counts down 3 s, then continues exactly where it stopped, in the middle of an ability if need be |
| The player stays away | The opponent wins (`FORFEIT_RULE` can make it a draw) |
| Someone was waited for during 60 s of one match | From then on, waits only 5 s each time |
| A player disconnects in the lobby | Keeps the place for 20 s |
| A player disconnects while searching | Leaves the queue at once |
| The same player opens a second tab from the first | The newest one plays, the older one is told |

The page does its part (`Connection.ts`, `Signal.ts`):

- During a match it asks the server for a sign of life every second. After 3 seconds without an answer it drops the line and opens a new one, because a dead line looks just like a quiet one.
- It tries again at once when the device finds a network, or when someone comes back to the tab.
- It warns the player when snapshots arrive in jerks or the way to the server is long. While nothing arrives, the own player stands still on the screen as well, just as it does on the server.
- While it is cut off, it shows how many seconds are left to come back. After 5 seconds it also offers a way out.

A returning player proves who they are with a random 256-bit token that only their own tab knows. The server stores its hash (`SessionStore.ts`). A room code or a player ID is not enough.

## Protection

| Against | Where |
| --- | --- |
| Other websites using the server | Origin check on every transport, `SocketServer.ts` |
| Malformed or oversized messages | `protocol.ts` checks every field, messages end at 4 KB |
| Guessing room codes, flooding | Limits per connection and per address, `RateLimiter.ts` |
| Forged addresses behind a proxy | `addressOf` in `SocketServer.ts` |
| Crossing into another room | Every action applies to the room the server has on file for that player |
| Made-up scores | Only the server's own results reach the leaderboard, `Ranking.ts` |

All settings come from environment variables (`config.ts`). The page contains no secrets. `VITE_SERVER_URL` is public by nature. The password of the database is only known to the server.

## Matches against a bot

`solo/SoloGame.ts` runs the same `GameSimulation` inside the page. Every input of the player plays one step, and the bot gives its input for the same step. `MatchClient` receives the snapshots as if they came from a server, so everything on screen works as it does online. The server is not involved. That is why these matches need no connection and can be paused.

The bot (`solo/Bot.ts`) is shown the same state a player sees and answers with key presses. It never learns what is hidden in a crate. A few times per second it makes a plan:

1. `Forecast.ts` works out when every tile will burn if nobody places another bomb.
2. `routes.ts` finds every tile the bot can reach unharmed, including those that first need a wait.
3. Everything worth doing there gets a score: a power-up, crates to break, an attack, or just getting closer.
4. The best idea that leaves a way out is carried out. Right before it places a bomb, the bot checks the way out again.

`tricks.ts` knows what each ability is good for and when it is worth using. `skills.ts` describes the three levels: how often a bot thinks, how soon it notices a bomb, whether it sees chain reactions coming and sets traps, and how far off its judgement can be. All of them walk as fast as the player. To check a change, let bots play each other: `client/test/bot-matches.ts`.

## Drawing

One WebGL renderer draws the scene with one camera (`camera/FollowCamera.ts`). If the page has room, the camera shows the whole arena. On a phone the tiles would get too small, so it comes closer and follows the player. An arrow at the edge then points to an opponent outside the picture (`Hud.pointAt`).

Crates, walls and particles share geometry and materials. When frames take too long, `AutoQuality.ts` lowers the detail, and undoes it if that did not help.

## Accounts and the leaderboard

There is no sign-in. The page creates an account by itself and keeps it in the storage of the browser, together with everything that was played there (`accounts.ts`). Its ID is 144 random bits, and it works like a password: whoever has it can add matches to that player's line. The page sends it to the server only. The server turns it into a hash and never shows it to anyone.

There are two lists:

- **This browser** is made by the page itself. It includes matches against bots, and only this browser can see it.
- **Everyone** is made by the server (`Ranking.ts`). After an online match, the room hands over the result together with the accounts that began it. A page cannot send in a score.

These matches do not count: both players gone, both sides with the same account, and someone leaving within the first 15 seconds. Nothing stops a person from playing against themselves with two browsers. Real accounts with a sign-in would make that harder.

The server keeps the whole list in memory (`Ranking.ts`) and reads the database only when it starts (`UpstashStore.ts`). It writes what has changed at most every 10 seconds, because the free plan allows 500,000 commands a month, and once more before it stops. If the database does not answer, the matches still count and are written later. `/health` says how it is going: `kept`, `loading`, `unreachable`, or `memory` if no database is set.

The database is a single Redis hash named `bomberwaks:ranking`, with one JSON entry per account. To remove a player, for example because of their name, delete the entry in the console of Upstash and restart the server. The server remembers the best 5,000 players.

To use another database, write a class with the three functions of `RankingStore` and pass it to `Ranking` in `index.ts`.

## One server only

All rooms live in the memory of a single process, so a restart ends the running matches. The leaderboard also expects to be the only one that writes to its database. Running several servers would need a way to send both players of a room to the same one.

This is also why the server runs on Render and not on Vercel, where the page is. Vercel Functions accept WebSockets, but two players of a room may reach different instances, and on the free plan every connection ends after five minutes ([Vercel's documentation](https://vercel.com/docs/functions/websockets)).

## Hosting

| Part | Host | Settings |
| --- | --- | --- |
| Page | Vercel | `vercel.json`, and `VITE_SERVER_URL` as an environment variable |
| Server | Render | `render.yaml`, and as environment variables `CLIENT_ORIGIN`, `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` |
| Leaderboard | Upstash | None |

`VITE_SERVER_URL` is built into the page, so a change takes effect with the next deployment. The server only accepts the addresses in `CLIENT_ORIGIN`. A page that it does not know finds out by itself: if the server answers `/health` but refuses three connections in a row, the menu says so (`Connection.ts`).
