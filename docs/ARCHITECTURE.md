# Architecture

How Bomberwaks works inside, for whoever changes it next. To run or deploy it, see the [README](../README.md).

## Who decides what

| Folder | Job |
| --- | --- |
| `shared/` | Rules, grid, message types and the simulation of a match. Server and page import the same source, so they cannot disagree. |
| `server/` | Decides everything that happens in a match, brings players together, and plays the bots. |
| `client/` | Sends key presses and draws what the server reports. |
| `e2e/` | Plays the finished game in real browsers. |

The page never sends a position, a hit or a result. It sends which keys are down, and the server works out the rest.

## One step of a match

The server plays 30 steps per second (`TickLoop.ts`). `GameSimulation.step()` in `shared/src/simulation` does one of them:

1. Old blasts go out.
2. Each player moves by their next input. Bombs are placed and abilities are used here too.
3. Players pick up power-ups.
4. Bombs that are due explode. A blast sets off every bomb it reaches in the same step, and each bomb explodes once.
5. Crates that broke reveal their power-ups.
6. Players inside a blast lose a life.
7. The match ends when only one player has lives left. If the last ones go out within 200 ms of each other, it is a draw. A match in which only bots are left ends at once.

The simulation knows nothing about sockets or real time. Its clock counts steps, so a match can stand still during a pause and can be tested without waiting.

## Two modes

`MODES` in `shared/src/modes.ts` says how many people play, how large the arena is and how long a match lasts. In the code they are called `duel` and `squad`. Players read "1 vs 1" and "1 vs 3" (`MODE_NAMES` in `messages.ts`).

Nothing else depends on the mode. A match has as many players as it was given, and everything that belongs to a player is found by their slot, 0 to 3. In a squad, everyone is on their own.

After a match in a quick squad, places may change: people move up and bots fill the gaps. Whoever looks for a player in a room therefore uses the player ID and not the slot.

## Characters and abilities

All ten characters walk at the same speed and have the same lives. Only the ability differs. `AbilitySystem.ts` carries it out, and every number is in `shared/src/rules.ts`: how long it lasts, how far it reaches and when it can be used again. The texts in the page (`client/src/ui/cast.ts`) take their numbers from there.

Four rules keep the abilities fair:

- Nothing takes a life without a warning. The dragon breathes in before there is fire, and a thrown bomb still has a fuse.
- An ability that helps more has a longer cooldown.
- Nobody can use one in the first 5 seconds.
- An ability that would do nothing at the moment is not used up.

`npm run balance` lets bots play every character against every other one and shows who wins how often. The cooldowns were chosen that way. After changing a number, run it again. The [test report](TEST_REPORT.md) has the latest table.

To add a character, add its ID to `CHARACTERS`, its ability to `AbilitySystem.ts` and `rules.ts`, its body to `client/src/game/characters`, its texts to `cast.ts`, and what bots do with it to `server/src/bot/tricks.ts`. The compiler points out what is missing.

## Over the network

- **Page to server:** one numbered input per step, with the direction keys, the bomb button and the ability button.
- **Server to page:** one snapshot per step, with all positions and the number of the last input used. What happened (a bomb, an explosion, a hit) travels as events, which always arrive. Snapshots without events may be skipped on a slow connection.
- **Your own player** moves at once. The page runs the same movement code as the server. When a snapshot arrives, it starts from there and replays the inputs the server has not used yet (`MatchClient.ts`).
- **Turns** do not have to be exact. `MatchClient.wayToTurn` keeps the old direction for a few steps if that leads into the turn that is pressed, and `CORNER_ASSIST` in `movement.ts` rounds the corner. The server gets the inputs as they were used, so nothing has to be corrected.
- **Opponents** are drawn slightly in the past, between two snapshots. The more unevenly snapshots arrive, the longer that delay (`Timeline.ts`). If nothing new arrives in time, they go on the way they were going for up to 8 steps, by the same movement code (`guess`). When the news comes, any difference fades away. After a longer gap they catch up at twice their speed (`moveOpponents`).
- **Cheating by speed** does not work: the server uses one input per step on average, however many arrive (`PlayerSystem.ts`).

## Rooms and lost connections

A room moves from `lobby` to `countdown` as soon as every place is taken and everyone is ready, and then to `playing`. It may switch between `playing` and `paused`, and ends in `results`. From there it goes to a rematch or back to the lobby (`GameRoom.ts`).

The first vote for a rematch starts a clock (`REMATCH_SECONDS`, sent as `rematchEndsAt`). If not everyone has accepted when it runs out, or the opponent leaves a duel, the room closes with the reason `rematch-declined`, and the pages go back to the main menu. The clock stops when nobody wants a rematch any more. If somebody chooses the lobby instead, whoever waited goes there as well.

| What happens | What the server does |
| --- | --- |
| Inputs arrive late or in bursts | Makes up for the last 0.6 seconds. The player catches up instead of being pulled back |
| Nothing heard from a player for up to 1.2 s in a match | Goes on. The player stands still |
| Nothing heard for longer, or the connection breaks | Pauses the match and tells the others. Nobody waits for a player who is out already |
| The player returns within 20 s | Counts down 3 s, then continues exactly where it stopped, in the middle of an ability if need be |
| The player stays away | They are out. In a duel the opponent wins (`FORFEIT_RULE` can make it a draw). Otherwise the match goes on |
| Someone was waited for during 60 s of one match | From then on, waits only 5 s each time |
| A player disconnects in the lobby | Keeps the place for 20 s |
| A player disconnects while searching | Leaves the queue at once. Back within 20 s, they go on waiting from where they were |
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

## Finding opponents, and bots

`Matchmaking.ts` has a queue for each mode. As soon as enough people wait, they get a room together. The page is told how many are waiting and at which times bots are offered (`BOT_OFFER_SECONDS`) and join by themselves (`BOT_FILL_SECONDS`). If everyone who is online already waits for the same mode, nobody else can come, and bots join after `BOT_ALONE_SECONDS`. `fillAt` is then earlier than `offerAt`, which is how the page knows. The server sends it again whenever that changes. If one person says yes, everyone who waits for the same mode comes along.

`Invitations.ts` asks everyone who is online and idle whether they want to join: those without a room, and those who sit alone or with bots in the lobby of a quick match. Each search asks everyone once, for `INVITE_SECONDS`. After "Not now", the same people do not ask again for a minute. The page gets `queue:invite`, with `null` when it is over, and answers with `queue:accept` or `queue:decline`. Accepting only works while someone waits and has a place left. It puts the player into the queue, and once somebody in a group has accepted, nobody has to be ready first. `SearchView.asked` tells those who wait how many are being asked.

`GameRoom.fillWithBots` gives the open places to bots. A bot is a member of the room like any other, with `isBot`. The search window says when bots join, but no label marks them in the lobby, the match or the leaderboard. Bots are always ready and always want a rematch. Private rooms have no bots.

`bot/BotRoster.ts` knows all bots there are. Each one keeps its name (a word and four digits), its character, its record and the number of its matches. Twenty are there from the beginning, two for each character. They take turns: an open place goes to the free bot with the fewest matches, and among equals to one whose character nobody in the room has. If all bots are in a room at the moment, a new one is made up, saved, and takes turns with the others from then on. A match counts when it begins, and so does a rematch, which keeps its bots.

A bot (`server/src/bot/Bot.ts`) is shown the same state a player sees and answers with key presses. It never learns what is hidden in a crate. A few times per second it makes a plan:

1. `Forecast.ts` works out when every tile will burn if nobody places another bomb, and where water stops the fire.
2. `routes.ts` finds every tile the bot can reach unharmed, including those that first need a wait. It knows the tunnels, and how long ice and water take.
3. Everything worth doing there gets a score: a power-up, crates to break, an attack, or just getting closer.
4. The best idea that leaves a way out is carried out. Right before it places a bomb, the bot checks the way out again.

`tricks.ts` knows what each ability is good for and when it is worth using. `skills.ts` describes how well a bot plays: how often a bot thinks, how soon it notices a bomb, whether it sees chain reactions coming and sets traps, how often it spares people and misjudges a fire, and how far off its judgement can be. Matches use the easy level. The normal and the hard one are there to compare characters. All bots walk as fast as people. To check a change, let bots play each other: `server/test/bot-matches.ts`.

Four bots take about 13 ms of computing time for each second of a match.

## Arenas and places

`MapGenerator.ts` has four layouts for each mode. The server picks one at random, fills it with crates, and picks one of the three places in `shared/src/places.ts`. A room never gets the same layout or place twice in a row. It is sent along with the map, so everyone sees the same one.

Each place has a special (`SPECIALS`). `MapGenerator.ts` turns it into two parts of the map, and the rules only ask for those, never for the place:

- `tunnels` lists the rows and columns that go all the way round. A player walks 0.45 tiles past the edge, and is then the same distance outside of the other end. So they always stand on a tile of the arena, and nothing else has to know about tunnels. Fire and jumps do not pass through, and a bomb at the other end closes the tunnel.
- `ground` says what the floor of each tile is. On ice everyone walks 1.5 times as fast, in water 0.7 times. Fire reaches the first tile of water and stops there, whatever it comes from. The numbers are in `rules.ts`.

`terrainOf` in `grid.ts` answers all questions about both. The server, the prediction on the page and the bots use it with the same movement code. Specials lie the same way for everyone, and ice and water keep three tiles away from every start.

`client/src/game/places.ts` describes each place: sky, light, ground, colours of walls and floor, and what stands and floats around. `scenery.ts` builds the trees and other things. To add a place, add its ID to `PLACES`, its special to `SPECIALS` and its look to `LOOKS`. `Specials.ts` draws gates, water and ice. The page builds a place when it is first needed, during the countdown.

## How strength looks

`client/src/game/might.ts` decides what a strong bomb and a strong player look like: `fireKind` from the reach of a bomb, `armorOf` from the lasting power-ups of a player. The rules and the server know nothing about it, so armor protects nobody and none of it changes the balance.

`FIRE` in `palette.ts` has the colours of each kind of fire. A blast does not say how far it could have reached, so `MatchView` asks the bomb it came from. `characters/armor.ts` models the plates and the shield around the body, and hangs each of them on the arm, leg or chest it belongs to. `FITS` has the measurements of each character. A new character needs a line there.

## Counting visitors

When Vercel builds the page, `visitorCount` in `client/vite.config.ts` adds the script of its Web Analytics. Other builds do not have it, because no other host serves that script. The room code in an invite link is cut off before anything is sent.

## Drawing

One WebGL renderer draws the scene with one camera (`camera/MatchCamera.ts`). It has three kinds of shots, and glides from one to the next: `above` (the default), `eyes` (first person, for whoever chooses it), and `behind` for the moment in which the match is decided. `App.wantedShot` says which one belongs to the moment. In first person it flies from `above` into the `eyes` during the countdown.

In first person, the camera is a little higher than the blocks and most of a tile behind the middle of the player, so that the openings on both sides are in the picture. Characters that the camera would be inside of are hidden. `controls/Steering.ts` turns the keys into directions on the map before they become a command, so the server knows nothing about the view, and both views play by the same rules. Left and right keep the meaning they had when they were pressed. The view turns once the player really faces the new way (`Steering.follow`), and until the corner the old direction goes along as `alt`. A short press is remembered for 450 ms. `ui/Minimap.ts` draws the arena from what the page knows about the match.

The shot from `above` is `camera/FollowCamera.ts`. If the page has room, it shows the whole arena. On a phone the tiles would get too small, so it comes closer and follows the player. Arrows at the edge then point to opponents outside the picture (`Hud.pointAt`). Whoever is out watches the closest player who is still in (`App.whomToWatch`).

Everything that stands still is painted by `surface()` in `surfaces.ts`. It returns a material in two versions. The cheap one is for low graphics. The rich one reflects the sky, and has close-up detail: grain, cracks and blades of grass that tilt the light. That detail comes from small repeating pictures, which `assets/relief.ts` works out when they are first needed, and it is laid on in the shader by world position, so no model needs coordinates for it. `Stage.dress()` puts the right version on everything, and has to be called after something new was added to the scene. `Occlusion.ts` draws the soft shade next to walls and crates as one picture on the floor, and draws it again when a crate breaks.

`Fire.ts` draws flames as soft puffs that cool from white to red and end as soot. They are see-through, so their draw order matters: smoke, then fire, then sparks and glow. Colours of these shaders are not tone mapped.

`Threats.ts` marks the floor: orange where the fire of a bomb will reach, red in the last second, and bright where it burns. `MatchClient.threats` works the tiles out with the rules that the server uses, from bombs that everyone can see anyway. So the marks tell nobody a secret, and bots do not use them.

### How the characters are made

`sculpt.ts` turns clay into a mesh. A `Clay` is a list of round lumps that melt into each other or are pressed in, and marks of paint. Every point also gets a `coat`: the length of its hair, or bare skin, wet, cloth or metal. `characters/anatomy.ts` has trunks, arms, legs and clothes for all animals, and each file next to it adds a head and what is special.

`pelt.ts` draws whatever the `coat` says with a single material. Hair is the same skin drawn again in up to 16 layers, each a little further out, with fewer layers the smaller it is on the screen. There is none with low graphics.

Modelling one character takes about 0.1 seconds, so `rig.ts` keeps every finished part. `workAhead` and `isReady` in `characters/index.ts` make parts bit by bit before they are needed: faces in the menu, the next guest, and armor during the countdown. `App.frame` draws nothing new until everyone in the scene is there.

The graphics card also needs time to learn a new kind of surface. `Stage.isWarm` has it do that in the background and says when it is done. Avoid anything that changes the number of lights or the kind of material during a match, because then all of it starts again. That is why the flash of an explosion stays when `AutoQuality` goes from high to medium. Frames in which something is still being prepared do not count for `AutoQuality`.

Whoever is out burns away (`addBurning`), while `Departure.ts` lets a see-through copy of the model float up in a pillar of light. It takes 2.2 seconds, a little less than the last look at the arena before the result (`LAST_LOOK_MS`).

Crates, walls and particles share geometry and materials. When frames take too long, `AutoQuality.ts` lowers the detail, and undoes it if that did not help. Below 28 frames a second it never undoes it. With medium graphics, where phones begin, shadows are drawn in every second frame.

## Accounts and the leaderboard

There is no sign-in. The page creates an account by itself and keeps it in the storage of the browser, together with everything that was played there (`accounts.ts`). The first name is a suggestion, and so is the first character. Each can be chosen once and stays for good (`isNameSuggested`, `isCharacterPicked`), after a question (`ui/KeepDialog.ts`). A browser holds three accounts (`MAX_ACCOUNTS`). Those who had more before this rule keep them. These are rules of the page: the server knows accounts only by their ID, and takes the name that comes with it. An ID is 144 random bits, and it works like a password: whoever has it can add matches to that player's line. The page sends it to the server only. The server turns it into a hash and never shows it to anyone.

There are two lists for each mode:

- **This browser** is made by the page itself, and only this browser can see it.
- **Everyone** is made by the server (`Leaderboards.ts`, with one `Ranking` for each mode). After a match, the room hands over the result together with the accounts that began it. A page cannot send in a score.

The lists are in the order of `score`, the points of all matches added up. The highest score of a single match is kept as `best`, for "New best score!" and the menu. Entries from before there was a sum begin with their `best`.

Matches against bots count like all others. Every bot has an account of its own, so bots appear on the list as well.

These matches do not count: everyone gone, two sides with the same account, and someone leaving a duel within the first 15 seconds. Nothing stops a person from playing against themselves with two browsers. Real accounts with a sign-in would make that harder.

The server keeps the lists and the bots in memory. `Keeper.ts` copies them to the database (`UpstashStore.ts`), which it reads only when the server starts. It writes what has changed at most every 20 seconds, because the free plan allows 500,000 commands a month, and once more before it stops. If the database does not answer, the matches still count and are written later. `/health` says how it is going: `kept`, `loading`, `unreachable`, or `memory` if no database is set. Without one, the leaderboards and the bots start over whenever the server does.

The database has three Redis hashes: `bomberwaks:ranking` for duels and `bomberwaks:ranking:squad` for squads, with one JSON entry per account, and `bomberwaks:bots`, with one per bot. To remove a player, for example because of their name, delete the entry in the console of Upstash and restart the server. The server remembers the best 5,000 players of each mode.

To use another database, write a class with the three functions of `RankingStore` and pass it to `Ranking` in `index.ts`.

## One server only

All rooms live in the memory of a single process, so a restart ends the running matches. The leaderboard also expects to be the only one that writes to its database. Running several servers would need a way to send all players of a room to the same one.

This is also why the server runs on Render and not on Vercel, where the page is. Vercel Functions accept WebSockets, but the players of a room may reach different instances, and on the free plan every connection ends after five minutes ([Vercel's documentation](https://vercel.com/docs/functions/websockets)).

## Hosting

| Part | Host | Settings |
| --- | --- | --- |
| Page | Vercel | `vercel.json`, and `VITE_SERVER_URL` as an environment variable |
| Server | Render | `render.yaml`, and as environment variables `CLIENT_ORIGIN`, `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` |
| Leaderboard | Upstash | None |

`VITE_SERVER_URL` is built into the page, so a change takes effect with the next deployment. The server only accepts the addresses in `CLIENT_ORIGIN`. A page that it does not know finds out by itself: if the server answers `/health` but refuses three connections in a row, the menu says so (`Connection.ts`).
