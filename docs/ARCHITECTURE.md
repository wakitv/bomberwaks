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
2. Each player moves by their next input. A bomb is placed here too.
3. Players pick up power-ups.
4. Bombs that are due explode. A blast sets off every bomb it reaches in the same step, and each bomb explodes once.
5. Crates that broke reveal their power-ups.
6. Players inside a blast lose a life.
7. The match ends if someone has no lives left. If the other player goes out within 200 ms, it is a draw.

The simulation knows nothing about sockets or real time. Its clock counts steps, so a match can stand still during a pause and can be tested without waiting.

## Over the network

- **Page to server:** one numbered input per step, with the direction keys and the bomb button.
- **Server to page:** one snapshot per step, with both positions and the number of the last input used. What happened (a bomb, an explosion, a hit) travels as events, which always arrive. Snapshots without events may be skipped on a slow connection.
- **Your own player** moves at once. The page runs the same movement code as the server. When a snapshot arrives, it starts from there and replays the inputs the server has not used yet (`MatchClient.ts`).
- **The opponent** is drawn slightly in the past, between two snapshots. The more unevenly snapshots arrive, the longer that delay (`Timeline.ts`).
- **Cheating by speed** does not work: the server uses one input per step on average, however many arrive (`PlayerSystem.ts`).

## Rooms and lost connections

A room moves from `lobby` to `countdown` to `playing`, may switch between `playing` and `paused`, and ends in `results`. From there it goes to a rematch or back to the lobby (`GameRoom.ts`).

| What happens | What the server does |
| --- | --- |
| Nothing heard from a player for 2.5 s in a match | Pauses the match and tells the opponent |
| The player returns within 20 s | Counts down 3 s, then continues exactly where it stopped |
| The player stays away, or uses up 40 s in one match | The opponent wins (`FORFEIT_RULE` can make it a draw) |
| A player disconnects in the lobby | Keeps the place for 20 s |
| A player disconnects while searching | Leaves the queue at once |
| The same player opens a second tab from the first | The newest one plays, the older one is told |

A returning player proves who they are with a random 256-bit token that only their own tab knows. The server stores its hash (`SessionStore.ts`). A room code or a player ID is not enough.

## Protection

| Against | Where |
| --- | --- |
| Other websites using the server | Origin check on every transport, `SocketServer.ts` |
| Malformed or oversized messages | `protocol.ts` checks every field, messages end at 4 KB |
| Guessing room codes, flooding | Limits per connection and per address, `RateLimiter.ts` |
| Forged addresses behind a proxy | `addressOf` in `SocketServer.ts` |
| Crossing into another room | Every action applies to the room the server has on file for that player |

All settings come from environment variables (`config.ts`). The page contains no secrets. `VITE_SERVER_URL` is public by nature.

## Matches against a bot

`solo/SoloGame.ts` runs the same `GameSimulation` inside the page. Every input of the player plays one step, and the bot gives its input for the same step. `MatchClient` receives the snapshots as if they came from a server, so everything on screen works as it does online. The server is not involved. That is why these matches need no connection and can be paused.

The bot (`solo/Bot.ts`) is shown the same state a player sees and answers with key presses. It never learns what is hidden in a crate. A few times per second it makes a plan:

1. `Forecast.ts` works out when every tile will burn if nobody places another bomb.
2. `routes.ts` finds every tile the bot can reach unharmed, including those that first need a wait.
3. Everything worth doing there gets a score: a power-up, crates to break, an attack, or just getting closer.
4. The best idea that leaves a way out is carried out. Right before it places a bomb, the bot checks the way out again.

`skills.ts` describes the three levels: how often a bot thinks, how soon it notices a bomb, whether it sees chain reactions coming and sets traps, and how far off its judgement can be. All of them walk as fast as the player. To check a change, let bots play each other: `client/test/bot-matches.ts`.

## Drawing

One WebGL renderer draws the scene with one camera (`camera/FollowCamera.ts`). If the page has room, the camera shows the whole arena. On a phone the tiles would get too small, so it comes closer and follows the player. An arrow at the edge then points to an opponent outside the picture (`Hud.pointAt`).

Crates, walls and particles share geometry and materials. When frames take too long, `AutoQuality.ts` lowers the detail, and undoes it if that did not help.

## Adding accounts and leaderboards

- `MatchStore.record()` receives every finished match with names, statistics and winner. Write a version backed by a database and pass it to `SocketServer` in `index.ts`.
- `SessionStore` creates anonymous players. Accounts would link a user to a session when they sign in, and store that user ID instead of the temporary player ID.

## One server only

All rooms live in the memory of a single process, so a restart ends the running matches. Running several servers would need a way to send both players of a room to the same one.
