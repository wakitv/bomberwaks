import { devices } from 'playwright-core';
import { io } from 'socket.io-client';
import { DEFAULT_RULES, DIR_DELTA, Dir, GRID_COLS, GRID_ROWS, PROTOCOL_VERSION, TICK_RATE, seededRandom, type Pair, type PlayerSlot, type PowerUpKind } from '@bomberwaks/shared';
import { ALONE, FOLDER, GRACE_SECONDS, type Environment } from './Environment';
import { Player, assert, expectedBlast, pause, same } from './Player';

/** Runs one numbered check. The numbers are those of the project brief. */
export type Check = (id: string, title: string, run: () => Promise<string | void>) => Promise<void>;
export type Scenario = (env: Environment, check: Check, players: Player[]) => Promise<void>;

const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const hearts = (player: Player, slot: PlayerSlot): Promise<number> => player.page.locator(`.panel--${slot} .panel__lives .icon:not(.icon--spent)`).count();

async function twoPages(env: Environment, players: Player[], options?: Parameters<Environment['player']>[1]): Promise<[Player, Player]> {
  const pair = await Promise.all([env.player('Player 1', options), env.player('Player 2', options)]);
  players.push(...pair);
  return pair;
}

async function enterNames(pair: [Player, Player], names = ['Ana', 'Ben']): Promise<void> {
  await Promise.all(
    pair.map(async (player, i) => {
      const field = player.page.locator('.menu .field__input');
      await field.fill(names[i]!);
      await field.blur();
    }),
  );
}

async function twoPlayers(env: Environment, players: Player[]): Promise<[Player, Player]> {
  const pair = await twoPages(env, players);
  await enterNames(pair);
  return pair;
}

/** From the menu into a running match, through a private room. */
async function intoMatch([one, two]: [Player, Player], characters?: Pair<string>): Promise<void> {
  if (characters) {
    await Promise.all(
      [one, two].map(async (player, i) => {
        await player.page.locator('.menu .me__face').click();
        await player.pick(characters[i]!);
      }),
    );
  }
  await one.click('Create private room', '.menu');
  await one.sees('.lobby', 'the lobby');
  await two.click('Join room', '.menu');
  await two.page.locator('.code-input').fill(one.room!.code);
  await two.page.keyboard.press('Enter');
  await two.sees('.lobby', 'the lobby');
  await two.click('Ready', '.lobby');
  await one.click('Ready', '.lobby');
  await Promise.all([one, two].map((player) => player.until('the match to begin', () => player.room?.phase === 'playing', 12_000)));
}

/** Whether both browsers are told the same about the match. One of them may hear it a moment later than the other. */
async function assertSameMatch(one: Player, two: Player): Promise<void> {
  const differences = (): string[] => {
    const [a, b] = [one.match!, two.match!];
    const parts = (['stats', 'bombs', 'powerUps'] as const).filter((part) => !equal(a[part], b[part]));
    return equal(a.map.cells, b.map.cells) ? parts : [...parts, 'arenas'];
  };
  const from = performance.now();
  while (differences().length > 0) {
    assert(performance.now() - from < 500, `The two browsers know different ${differences().join(' and ')}`);
    await pause(5);
  }
}

/** Whether both pages draw both players where the server has them. Everyone has to stand still. */
async function assertSamePicture(one: Player, two: Player): Promise<void> {
  for (const viewer of [one, two]) {
    const tags = await viewer.drawn();
    for (const slot of [0, 1] as const) {
      const { x, y } = one.position(slot);
      const away = Math.min(...tags.map((tag) => Math.hypot(tag.x - (x - (GRID_COLS - 1) / 2), tag.z - (y - (GRID_ROWS - 1) / 2))));
      assert(away < 0.02, `${viewer.label}'s page shows Player ${slot + 1} ${away.toFixed(2)} tiles away from where they are`);
    }
  }
}

/** Stands on an own bomb until it hurts. */
async function loseLife(player: Player): Promise<void> {
  const { lives } = player.stats;
  await player.placeBomb();
  await player.until('its own bomb to hurt', () => player.stats.lives < lives, 5000);
}

function noProblems(players: Player[]): void {
  for (const { label, problems } of players) assert(problems.length === 0, `${label}'s page reported: ${problems.join('; ')}`);
}

/* -------------------------------------------------------------------- match */

export const match: Scenario = async (env, check, players) => {
  const [one, two] = await twoPlayers(env, players);
  const both = [one, two];

  await check('1', 'Player 1 can create a room', async () => {
    await one.click('Create private room', '.menu');
    await one.sees('.lobby', 'the lobby');
    const shown = await one.page.locator('.ticket__code').getAttribute('data-code');
    assert(/^[A-HJ-KM-NP-Z2-9]{6}$/.test(shown ?? ''), `"${shown}" is not a room code`);
    assert(shown === one.room!.code, 'The page shows a different code than the server sent');
    return `code ${shown}`;
  });

  await check('2', 'Player 2 can join with the code', async () => {
    await two.click('Join room', '.menu');
    const input = two.page.locator('.code-input');
    const wrong = one.room!.code.startsWith('A') ? 'BBBBBB' : 'AAAAAA';
    await input.pressSequentially(wrong);
    await two.page.keyboard.press('Enter');
    await two.reads('.dialog[open] .form-error', /room/i);
    await input.fill('');
    await input.pressSequentially(one.room!.code.toLowerCase());
    await two.page.keyboard.press('Enter');
    await two.sees('.lobby', 'the lobby');
    assert(two.room!.code === one.room!.code, 'Player 2 is in a different room');
    return 'a wrong code is refused first';
  });

  await check('3', 'Both players appear in the lobby', async () => {
    for (const player of both) {
      await player.reads('.seat--0 .seat__name', 'Ana');
      await player.reads('.seat--1 .seat__name', 'Ben');
    }
    await one.shot('match-lobby');
  });

  await check('+', 'Everyone picks a character, and both see it', async () => {
    await one.click('Change character', '.lobby');
    await one.pick('Cat');
    await two.click('Change character', '.lobby');
    assert((await two.page.locator('.choose .tile').count()) === 10, 'There are not ten characters');
    await two.pick('Gorilla');
    for (const player of both) {
      await player.reads('.seat--0 .seat__cast', 'Cat: Nine lives');
      await player.reads('.seat--1 .seat__cast', 'Gorilla: Bomb toss');
    }
    return 'a cat against a gorilla';
  });

  await check('4', 'Both players can ready up', async () => {
    await one.click('Ready', '.lobby');
    for (const player of both) await player.sees('.seat--0 .stamp', "Player 1's ready stamp");
    await two.reads('.lobby__hint', 'Ana is ready. The match starts when you are too.');
    await one.click('Not ready', '.lobby');
    await two.click('Ready', '.lobby');
    for (const player of both) {
      await player.sees('.seat--1 .stamp', "Player 2's ready stamp");
      await player.page.locator('.seat--0 .stamp').waitFor({ state: 'hidden' });
    }
    await pause(1000);
    for (const player of both) assert(player.room!.phase === 'lobby', 'The match starts before both are ready');
    return 'nothing starts while only one of them is';
  });

  await check('5', 'The match starts by itself when both are ready', async () => {
    await one.click('Ready', '.lobby');
    const began = await Promise.all(both.map((player) => player.until('the match to begin', () => player.room?.phase === 'playing', 12_000).then(() => performance.now())));
    assert(one.match!.matchId === two.match!.matchId, 'The players are in different matches');
    assert(equal(one.match!.map, two.match!.map), 'The players received different arenas');
    const gap = Math.abs(began[0]! - began[1]!);
    assert(gap < 120, `One player starts ${gap.toFixed(0)} ms before the other`);
    for (const player of both) {
      await player.sees('.hud', 'the match');
      assert(equal(player.match!.players.map(({ character }) => character), ['cat', 'gorilla']), 'They do not play as whom they have picked');
    }
    return `both start within ${gap.toFixed(0)} ms, in the same arena`;
  });

  await check('6', 'Every player has one camera, and the whole screen', async () => {
    for (const player of both) {
      const camera = await player.camera();
      const { width, height } = player.page.viewportSize()!;
      const bar = (await player.page.locator('.hud__bar').boundingBox())!;
      // A computer has room for the whole arena.
      for (const col of [-0.5, GRID_COLS - 0.5]) {
        for (const row of [-0.5, GRID_ROWS - 0.5]) {
          const { x, y } = player.onPage(camera, { col, row });
          assert(x > 0 && x < width && y > bar.height && y < height, `${player.label} cannot see the corner at column ${col}, row ${row}`);
        }
      }
    }
    await Promise.all(both.map((player) => player.shot('match-start')));
    return 'the whole arena is in the picture';
  });

  await check('7', 'Both players can move independently', async () => {
    const home = two.tile();
    await one.walk([{ col: 0, row: 9 }]);
    assert(same(two.tile(1), home), "Player 1's keys also moved Player 2");
    // Now both at the same time.
    await Promise.all([one.walk([{ col: 0, row: 8 }]), two.walk([{ col: 12, row: 1 }, { col: 12, row: 2 }])]);
    for (const player of both) {
      await player.until('both players to arrive', () => same(player.tile(0), { col: 0, row: 8 }) && same(player.tile(1), { col: 12, row: 2 }), 1000);
    }
  });

  let bombs: Awaited<ReturnType<Player['placeBomb']>>[] = [];
  let before = structuredClone(one.match!.map);
  await check('8', 'Both players can place bombs', async () => {
    before = structuredClone(one.match!.map);
    bombs = await Promise.all([one.placeBomb(), two.placeBomb()]);
    assert(same(bombs[0]!, { col: 0, row: 8 }) && same(bombs[1]!, { col: 12, row: 2 }), 'A bomb is on the wrong tile');
    assert(bombs[0]!.owner === 0 && bombs[1]!.owner === 1 && bombs[0]!.id !== bombs[1]!.id, 'The bombs have wrong owners or IDs');
  });

  await check('9', 'Bombs are the same for both players', async () => {
    for (const player of both) await player.until('both bombs', () => player.of('bomb-placed').length === 2, 1000);
    assert(equal(one.of('bomb-placed'), two.of('bomb-placed')), 'The players received different bombs');
    for (const player of both) for (const slot of [0, 1]) await player.reads(`.panel--${slot} .stat--bomb b`, '0/1');
    await Promise.all(both.map((player) => player.shot('match-bombs')));
  });

  const expected = bombs.map((bomb) => expectedBlast(before, bomb));
  await check('10', 'Explosions destroy the correct blocks', async () => {
    // Player 1 runs. Player 2 stays, for the next check.
    const danger = one.danger(bombs[0]!, bombs[0]!.range);
    await one.walk(one.pathTo((tile) => !danger(tile))!);
    for (const player of both) await player.until('both explosions', () => player.of('explosion').flatMap(({ blasts }) => blasts).length === 2, 5000);
    const blasts = one.of('explosion').flatMap((event) => event.blasts);
    bombs.forEach((bomb, i) => {
      const blast = blasts.find(({ id }) => id === bomb.id)!;
      assert(Math.abs(blast.startedAt - bomb.placedAt - 3000) <= 1000 / TICK_RATE, `A bomb went off after ${blast.startedAt - bomb.placedAt} ms`);
      assert(equal(blast.arms, expected[i]!.arms), `The blast reaches ${blast.arms}, but the rules say ${expected[i]!.arms}`);
    });
    const should = expected.flatMap(({ crates }) => crates).sort((a, b) => a - b);
    const did = one.of('explosion').flatMap(({ crates }) => crates).sort((a, b) => a - b);
    assert(equal(did, should), `Crates ${did} broke, but the rules say ${should}`);
    await assertSameMatch(one, two);
    return `${should.length} crates, exactly as the rules say`;
  });

  await check('11', 'Players take the correct damage', async () => {
    for (const player of both) {
      await player.until('the damage', () => player.of('player-hurt').length === 1, 1000);
      assert(player.match!.stats[0].lives === 3 && player.match!.stats[1].lives === 2, 'Wrong number of lives');
      await pause(60);
      assert((await hearts(player, 0)) === 3 && (await hearts(player, 1)) === 2, `${player.label} sees wrong hearts`);
    }
    const [hurt] = one.of('player-hurt');
    assert(hurt!.slot === 1 && hurt!.by === 1, 'The wrong player was hurt');
    return 'one hit costs one life, the player in safety keeps all';
  });

  await check('12', 'Power-ups are the same for both players', async () => {
    const before = structuredClone(one.stats);
    const [pickups, placed] = [one.of('power-up-collected').length, one.of('bomb-placed').length];
    const collected = () => one.of('power-up-collected').slice(pickups).filter(({ slot }) => slot === 0);
    const collect = async (): Promise<void> => {
      for (let round = 0; round < 14 && collected().length === 0; round++) {
        const { powerUps } = one.match!;
        const path = one.pathTo((tile) => powerUps.some((powerUp) => same(powerUp, tile)));
        if (path) {
          await one.walk(path);
          await one.until('the power-up', () => collected().length > 0, 1000);
        } else {
          await one.breakCrates();
        }
      }
    };
    await Promise.all([collect(), loseLife(two)]);
    // Usually one, but another may lie on the way.
    const kinds = collected().map(({ id }) => one.of('power-up-spawned').find(({ powerUp }) => powerUp.id === id)!.powerUp.kind);
    assert(kinds.length > 0, 'No power-up was found in 14 rounds');
    await two.until('the same pickups', () => equal(two.of('power-up-collected'), one.of('power-up-collected')), 1000);
    await assertSameMatch(one, two);
    const count = (kind: PowerUpKind) => kinds.filter((other) => other === kind).length;
    const used = one.of('bomb-placed').slice(placed).filter(({ bomb }) => bomb.owner === 0 && bomb.special).length;
    const should = {
      maxBombs: before.maxBombs + count('bomb'),
      range: before.range + count('fire'),
      speedLevel: before.speedLevel + count('speed'),
      specialCharges: before.specialCharges + count('special') - used,
    };
    const now = one.stats;
    for (const name of Object.keys(should) as (keyof typeof should)[]) {
      assert(now[name] === should[name], `After "${kinds.join(', ')}", ${name} is ${now[name]} instead of ${should[name]}`);
    }
    assert(count('shield') === 0 || now.shieldUntil > one.clock, 'The shield had no effect');
    assert(two.stats.pickups === 0 && two.stats.range === 2 && two.stats.maxBombs === 1, 'It also changed Player 2');
    await pause(80);
    const panels = await Promise.all(both.map((player) => player.text('.panel--0 .panel__stats')));
    assert(panels[0] === panels[1], 'The two browsers show different values');
    return `collected "${kinds.join(', ')}"`;
  });

  await check('6', 'On a small screen, each camera follows its own player', async () => {
    const [width, height] = [340, 620];
    await Promise.all(both.map((player) => player.page.setViewportSize({ width, height })));
    await pause(600);
    const look = async (player: Player) => {
      const camera = await player.camera();
      const { x, y } = player.onPage(camera, player.tile());
      assert(x > 20 && x < width - 20 && y > 80 && y < height - 10, `${player.label} cannot see their own player`);
      return camera.position;
    };
    // Player 1 is somewhere on the left, Player 2 at home on the right.
    const [home, other] = [await look(one), await look(two)];
    assert(other.x - home.x > 1, 'Both players see the same part of the arena');
    for (let round = 0; ; round++) {
      // To the reachable tile that is furthest to the right.
      let goal = one.tile();
      one.pathTo((tile) => (tile.col > goal.col && (goal = tile), false));
      await one.walk(one.pathTo((tile) => same(tile, goal))!);
      await pause(900);
      const moved = (await look(one)).x - home.x;
      if (moved > 0.6) {
        const still = await look(two);
        assert(Math.hypot(still.x - other.x, still.z - other.z) < 0.05, "Player 2's camera moved with Player 1");
        await one.shot('match-small');
        await Promise.all(both.map((player) => player.page.setViewportSize({ width: 1100, height: 620 })));
        return `Player 1's view moved by ${moved.toFixed(1)} tiles, Player 2's stayed`;
      }
      assert(round < 10, 'Player 1 never got far enough for the camera to move');
      await one.breakCrates();
    }
  });

  await check('13', 'One player can win', async () => {
    await loseLife(two);
    for (const player of both) {
      await player.until('the result', () => player.result, 3000);
      assert(player.result!.winner === 0 && player.result!.reason === 'elimination', 'The server names the wrong winner');
      await player.sees('.results', 'the result screen');
    }
    await one.reads('.results__title', 'You win!');
    await two.reads('.results__title', 'Ana wins!');
    await pause(700);
    await Promise.all(both.map((player) => player.shot('match-result')));
  });

  await check('+', 'Both browsers remember the match', async () => {
    const [ana, ben] = one.result!.players.map(({ name, stats }) => ({ name, score: stats.score }));
    const lines = (me: string): string[] =>
      [ana!, ben!].sort((a, b) => b.score - a.score).map(({ name, score }) => `${name} | ${name === me ? 'You' : 'Met online'} | ${score.toLocaleString('en-US')} | ${name === 'Ana' ? 1 : 0} of 1`);
    for (const [player, me] of [[one, 'Ana'], [two, 'Ben']] as const) {
      const shown = await player.board('This browser', '.results');
      assert(equal(shown, lines(me)), `${player.label}'s leaderboard says "${shown.join('", "')}" instead of "${lines(me).join('", "')}"`);
      await player.sees('.results', 'the result screen again');
    }
    return `Ana with ${ana!.score} points, Ben with ${ben!.score}`;
  });

  await check('17', 'Rematch works', async () => {
    const { matchId } = one.match!;
    await one.click('Rematch', '.results');
    await two.reads('.results__hint', 'Ana wants a rematch!');
    await two.click('Rematch', '.results');
    for (const player of both) {
      await player.until('a new match', () => player.match!.matchId !== matchId && player.room?.phase === 'playing', 12_000);
      await player.sees('.hud', 'the match');
      assert(player.match!.stats.every(({ lives, score }) => lives === 3 && score === 0), 'Lives or scores were not reset');
      assert(same(player.tile(0), { col: 0, row: 10 }) && same(player.tile(1), { col: 12, row: 0 }), 'The players are not back at their corners');
    }
    assert(equal(one.room!.series.wins, [1, 0]), 'The first win was not counted');
  });

  await check('+', 'Abilities work for both, but not before their time', async () => {
    const used = (player: Player, slot: PlayerSlot): number => player.of('ability-used').filter((event) => event.slot === slot).length;
    await pause(500);
    await Promise.all([one.pressAbility(), two.pressAbility()]);
    await pause(400);
    for (const player of both) {
      assert(used(player, 0) + used(player, 1) === 0, 'An ability works right after the start');
      await player.sees('.hud__ability[data-state="waiting"] .ability__seconds', 'how long the ability still takes');
    }

    // Nothing can hurt the cat for a second. So it stays on its own bomb.
    await one.until('the right moment for a bomb', () => one.clock > 2700);
    const bomb = await one.placeBomb();
    await one.until('the bomb to be about to go off', () => one.clock > bomb.detonatesAt - 420);
    await one.pressAbility();
    for (const player of both) await player.until("the cat's ability", () => used(player, 0) === 1, 1000);
    await one.shot('match-abilities');
    await one.until('the fire to go out', () => one.of('explosion').length > 0 && one.clock > bomb.detonatesAt + 700, 3000);
    assert(one.stats.lives === 3, 'The cat was hurt by its own bomb');
    await one.sees('.hud__ability[data-state="waiting"]', 'that it has to wait now');
    await one.pressAbility();

    // The gorilla throws a bomb over whatever is in the way. It lands on the furthest free tile.
    const room = () => {
      const [{ col, row }, { dx, dy }] = [two.tile(), DIR_DELTA[two.match!.motion[1][2]]];
      return [4, 3, 2].map((distance) => ({ col: col + dx * distance, row: row + dy * distance })).find((tile) => two.isOpen(tile));
    };
    if (!room()) {
      // The two tiles below its start are free in every arena.
      await two.steer(Dir.Down);
      await two.until('it to turn', () => two.match!.motion[1][2] === Dir.Down, 1000);
      await two.steer(Dir.None);
      await pause(300);
    }
    const [from, target] = [two.tile(), room()];
    assert(target, 'The gorilla has no room to throw');
    await two.sees('.hud__ability[data-state="ready"]', 'that the ability is ready');
    await two.pressAbility();
    for (const player of both) await player.until('the thrown bomb', () => player.of('bomb-thrown').length === 1, 1000);
    const [thrown] = two.of('bomb-thrown');
    assert(equal(one.of('bomb-thrown')[0], thrown), 'The two browsers know different throws');
    assert(same(thrown!.bomb, target), `The bomb lands at column ${thrown!.bomb.col}, row ${thrown!.bomb.row} instead of ${target.col}, ${target.row}`);
    const expected = expectedBlast(one.match!.map, thrown!.bomb);
    const blast = () => one.of('explosion').flatMap(({ blasts }) => blasts).find(({ id }) => id === thrown!.bomb.id);
    await Promise.all(both.map((player) => player.shot('match-toss')));
    await one.until('the thrown bomb to go off', blast, 3000);
    assert(equal(blast()!.arms, expected.arms), 'The thrown bomb burns other tiles than the rules say');
    for (const slot of [0, 1] as const) for (const player of both) assert(used(player, slot) === 1, `Player ${slot + 1} could use the ability again at once`);
    await assertSameMatch(one, two);
    return `the cat survives its own bomb, the gorilla throws one ${Math.abs(target.col - from.col) + Math.abs(target.row - from.row)} tiles far`;
  });

  await check('+', 'Neither browser reported an error', async () => noProblems(both));
};

/* -------------------------------------------------------------- leaderboard */

export const leaderboard: Scenario = async (env, check, players) => {
  const pair = await twoPages(env, players);
  const [one, two] = pair;
  const visitor = await env.player('Visitor');
  players.push(visitor);
  // Names are only ever text, whatever is in them.
  const names = ['<b>Boom</b>', 'Zündi'];
  await enterNames(pair, names);
  await intoMatch(pair, ['Dragon', 'Robot']);
  /** The two lines as they have to be, for whoever looks at them. */
  let expected = (_viewer: Player): string[] => [];
  const ours = (lines: string[]): string[] => lines.filter((line) => names.some((name) => line.startsWith(name)));

  await check('+', 'Everyone online sees the same top players', async () => {
    // The window is open all the time, and brings the match by itself.
    await visitor.click('Leaderboard', '.menu');
    for (let life = 3; life > 0; life--) await loseLife(two);
    await Promise.all(pair.map((player) => player.until('the result', () => player.result, 3000)));
    await visitor.sees(`.board tbody tr:has-text("${names[1]}")`, 'the new player on the list', 13_000);
    await visitor.shot('leaderboard-visitor');
    await visitor.page.keyboard.press('Escape');

    const results = one.result!.players.map(({ name, stats }, slot) => ({ name, score: stats.score, slot }));
    expected = (viewer) =>
      results
        .toSorted((a, b) => b.score - a.score)
        .map(({ name, score, slot }) => `${name} | ${viewer === pair[slot] ? 'You' : ['Dragon', 'Robot'][slot]} | ${score.toLocaleString('en-US')} | ${slot === 0 ? 1 : 0} of 1`);
    for (const [player, inside] of [[visitor, '.menu'], [one, '.results'], [two, '.results']] as const) {
      const all = await player.board('Everyone', inside);
      assert(equal(ours(all), expected(player)), `${player.label} sees "${ours(all).join('", "')}" instead of "${expected(player).join('", "')}"`);
      const scores = all.map((line) => Number(line.split(' | ').at(-2)!.replaceAll(',', '')));
      assert(equal(scores, scores.toSorted((a, b) => b - a)), 'The best score is not first');
    }
    const place = await one.page.locator('.board__place').textContent();
    assert(/^You are number \d+ of \d+\.$/.test(place ?? ''), `Player 1 reads "${place}"`);
    return `"${expected(visitor).join('", "')}"`;
  });

  if (visitor.cable) {
    await check('+', 'The top players are still there after the server has started anew', async () => {
      // The server collects what it writes for a moment.
      const isSaved = (): boolean => names.every((name) => [...env.database.hash.values()].some((line) => line.includes(JSON.stringify(name))));
      for (let i = 0; i < 120 && !isSaved(); i++) await new Promise((done) => setTimeout(done, 100));
      const port = await env.startServer();
      for (const player of [visitor, one]) player.cable!.moveTo(port);
      await one.reads('.notice', 'The server has started anew, so your room is gone.', 8000);
      for (const player of [visitor, one]) {
        await player.sees('.menu__status[data-state="online"]', 'the connected menu', 10_000);
        const all = ours(await player.board('Everyone'));
        assert(equal(all, expected(player)), `${player.label} sees "${all.join('", "')}" instead of "${expected(player).join('", "')}"`);
      }
      return 'the new one reads them from the database';
    });
  }
  await check('+', 'No browser reported an error', async () => noProblems(players));
};

/* --------------------------------------------------------------------- draw */

export const draw: Scenario = async (env, check, players) => {
  const [one, two] = await twoPlayers(env, players);
  await intoMatch([one, two]);
  await check('14', 'Simultaneous elimination is a draw', async () => {
    for (let life = 3; life > 0; life--) await Promise.all([loseLife(one), loseLife(two)]);
    for (const player of [one, two]) {
      await player.until('the result', () => player.result, 3000);
      assert(player.result!.winner === null && player.result!.reason === 'elimination', `The server says winner ${player.result!.winner}, ${player.result!.reason}`);
      await player.sees('.results', 'the result screen');
      await player.reads('.results__title', 'Draw!');
    }
    await one.shot('draw-result');
    noProblems([one, two]);
  });
};

/* --------------------------------------------------------------- connection */

export const connection: Scenario = async (env, check, players) => {
  const [one, two] = await twoPlayers(env, players);
  await intoMatch([one, two]);
  await loseLife(two);
  const { cable } = two;
  const code = one.room!.code;

  /** The match goes on, and nothing was lost or changed. */
  const goesOn = async (): Promise<void> => {
    for (const player of [one, two]) {
      await player.until('the match to go on', () => player.room?.phase === 'playing', 12_000);
      assert(player.match!.stats[1].lives === 2 && player.match!.stats[0].lives === 3, 'Lives changed');
    }
    assert(two.slot === 1, 'Player 2 came back as someone else');
    assert(equal(one.match!.map.cells, two.match!.map.cells), 'The arenas differ');
    // A key that is let go late may have taken it further than planned, so it can be anywhere.
    const from = two.tile();
    await two.walk(two.pathTo((tile) => !same(tile, from))!);
    await one.until('Player 2 to move again', () => !same(one.tile(1), from), 1000);
  };

  if (cable) {
    await check('15', 'A lost signal pauses the match', async () => {
      cable.silence();
      const from = performance.now();
      const since = (): string => ((performance.now() - from) / 1000).toFixed(1);
      // Whoever has the bad line is told first.
      const told = two.reads('.banner:not([hidden]) .banner__title', 'No signal', 3000).then(since);
      await one.glimpses('.panel--1 .panel__silence', 'that nothing comes from Player 2');
      await one.reads('.banner:not([hidden]) .banner__title', 'Ben lost connection', 3000);
      const noticed = since();
      const { tick } = one.match!;
      await two.reads('.cover[open] p', /Connection lost/, 5000);
      await two.reads('.cover__note', /^You have [1-6] more seconds? to come back\.$/);
      assert(one.match!.tick === tick, 'The match goes on without Player 2');
      await Promise.all([one.shot('connection-paused'), two.shot('connection-lost')]);
      return `Player 2 is told after ${await told} s, and Player 1 after ${noticed} s`;
    });
    await check('16', 'The match goes on when the signal returns', async () => {
      cable.restore();
      await goesOn();
    });
    await check('16', 'Reconnecting after a broken connection', async () => {
      const stranger = await env.player('Stranger');
      players.push(stranger);
      await stranger.click('Join room', '.menu');
      await stranger.page.locator('.code-input').fill(code);
      cable.cut();
      await two.reads('.cover[open] p', /Connection lost/);
      await one.reads('.banner:not([hidden]) .banner__title', 'Ben lost connection');
      await stranger.page.keyboard.press('Enter');
      await stranger.reads('.dialog[open] .form-error', /./);
      const refusal = await stranger.text('.dialog[open] .form-error');
      cable.restore();
      await goesOn();
      return `a stranger with the room code is refused: "${refusal}"`;
    });
  }
  await check('+', 'Looking at another tab does not count as leaving', async () => {
    await two.page.evaluate(() => window.__setHidden(true));
    const { tick } = one.match!;
    // Well beyond the silence after which a player counts as gone.
    for (let i = 0; i < 40; i++) {
      await pause(100);
      assert(one.room!.phase === 'playing', 'The match stopped');
    }
    assert(one.match!.tick - tick > 100, 'The match did not go on');
    await two.page.evaluate(() => window.__setHidden(false));
    await goesOn();
  });
  await check('16', 'Reloading the page returns to the match', async () => {
    const { playerId } = two;
    await two.page.reload();
    await two.until('the match', () => two.match && two.playerId === playerId, 8000);
    await two.sees('.hud', 'the match');
    await goesOn();
  });
  await check('15', 'A player who stays away forfeits', async () => {
    const from = performance.now();
    await two.page.goto('about:blank');
    await one.until('the result', () => one.result, (env.remote ? 45 : GRACE_SECONDS + 5) * 1000);
    assert(one.result!.winner === 0 && one.result!.reason === 'forfeit', 'Player 1 does not win');
    await one.sees('.results', 'the result screen');
    await one.reads('.results__title', 'You win!');
    await one.reads('.results__reason', 'Ben left the match.');
    await one.shot('connection-forfeit');
    return `after ${((performance.now() - from) / 1000).toFixed(0)} s of waiting`;
  });
  await check('+', "The remaining player's browser reported no error", async () => noProblems([one]));
};

/* --------------------------------------------------------- slow connection */

export const slow: Scenario = async (env, check, players) => {
  const [one, two] = await twoPlayers(env, players);
  await intoMatch([one, two]);
  // Both far from the server: about 150 ms there and back, and never quite the same.
  for (const { cable } of [one, two]) if (cable) cable.delay = { ms: 75, jitter: 25 };
  await pause(1200);

  await check('+', 'Own steps show at once over a slow connection', async () => {
    const times: number[] = [];
    for (let i = 0; i < 6; i++) {
      await one.page.evaluate(() => (window.__tags.length = 0));
      const { row } = one.tile();
      await one.steer(row === 10 ? 1 : 2);
      await pause(300);
      await one.steer(0);
      const delay = await one.page.evaluate(() => {
        const mine = window.__tags.filter(({ x }) => x < 0);
        const before = mine.filter(({ at }) => at < window.__keyAt).at(-1);
        const start = before ?? mine[0]!;
        return mine.find(({ at, z }) => at > window.__keyAt && Math.abs(z - start.z) > 0.005)!.at - window.__keyAt;
      });
      times.push(delay);
      await pause(350);
    }
    times.sort((a, b) => a - b);
    const typical = times[times.length >> 1]!;
    assert(typical < 75, `A step takes ${typical.toFixed(0)} ms to show`);
    return `${typical.toFixed(0)} ms from key press to movement, with ${await one.text('.signal__ping')} to the server`;
  });

  await check('+', "The opponent's steps stay smooth over a slow connection", async () => {
    await two.page.evaluate(() => (window.__tags.length = 0));
    for (let i = 0; i < 4; i++) {
      const { row } = one.tile();
      await one.walk(row === 10 ? [{ col: 0, row: 9 }, { col: 0, row: 8 }] : one.pathTo((tile) => tile.col === 0 && tile.row === 10)!);
    }
    await pause(600);
    const path = await two.page.evaluate(() => window.__tags.filter(({ x }) => x < 0));
    const jumps = path.slice(1).map((tag, i) => ({ step: Math.hypot(tag.x - path[i]!.x, tag.z - path[i]!.z), ms: tag.at - path[i]!.at }));
    const distance = jumps.reduce((sum, { step }) => sum + step, 0);
    assert(distance > 6, `Player 2 only saw ${distance.toFixed(1)} tiles of movement`);
    // Faster than any player can walk would look like a jump.
    const speeds = jumps.filter(({ ms }) => ms > 4 && ms < 100).map(({ step, ms }) => (step / ms) * 1000).sort((a, b) => a - b);
    const fastest = speeds[Math.floor(speeds.length * 0.995)]!;
    // On a busy computer some frames take long. Whatever is walked in the extra time is no jump.
    const largest = Math.max(...jumps.map(({ step, ms }) => step - (Math.max(0, ms - 17) / 1000) * DEFAULT_RULES.baseSpeed));
    assert(largest < 0.3, `Player 1 jumps by ${largest.toFixed(2)} tiles`);
    const [here, there] = [one.position(0), path.at(-1)!];
    assert(Math.abs(here.y - 5 - there.z) < 0.02, 'Player 1 ends up in a different place on the other screen');
    return `largest step between two frames ${largest.toFixed(2)} tiles, top speed ${fastest.toFixed(1)} tiles/s (walking is 3.6)`;
  });
  noProblems([one, two]);
};

/* --------------------------------------------------------------- bad lines */

export const unstable: Scenario = async (env, check, players) => {
  const [one, two] = await twoPlayers(env, players);
  await intoMatch([one, two], ['Alien', 'Tiger']);
  const both = [one, two];
  const [far, shaky] = [one.cable, two.cable];
  if (!far || !shaky) return;
  const device = two.page.context();

  await check('+', 'Playing over bad lines, both pages show the same', async () => {
    // One is far away. The signal of the other one comes and goes.
    far.delay = { ms: 170, jitter: 25 };
    shaky.delay = { ms: 90, jitter: 40 };
    const random = seededRandom(11);
    const end = performance.now() + 15_000;
    const play = async (player: Player): Promise<void> => {
      let bombs = 0;
      while (performance.now() < end) {
        await player.steer(Math.floor(random() * 5) as Dir);
        if (random() < 0.3) await player.pressAbility();
        // Not enough of them to end the match.
        if (bombs < 2 && random() < 0.1) {
          bombs++;
          await player.pressBomb();
        }
        await pause(100 + random() * 250);
      }
      await player.steer(Dir.None);
    };
    const flicker = async (): Promise<number> => {
      let times = 0;
      while (performance.now() < end) {
        await pause(800 + random() * 1000);
        shaky.silence();
        await pause(200 + random() * 500);
        shaky.restore();
        times++;
      }
      return times;
    };
    const warning = '.hud__warning';
    const [, , times] = await Promise.all([
      play(one),
      play(two),
      flicker(),
      two.sees(warning, 'that the signal is weak').then(() => two.shot('unstable-weak')),
      one.sees(warning, 'that the way to the server is long', 14_000),
    ]);
    await pause(1500);
    for (const player of both) assert(player.room!.phase === 'playing', 'The match was interrupted');
    const uses = [0, 1].map((slot) => one.of('ability-used').filter((event) => event.slot === slot).length);
    assert(uses.every((count) => count > 0), 'Someone never got to use their ability');
    await assertSameMatch(one, two);
    await assertSamePicture(one, two);
    // A long way that stays the same is only mentioned once. A flickering signal is, for as long as it flickers.
    assert(!(await one.page.locator(warning).isVisible()), 'The warning about a long way stays for ever');
    await two.page.locator(warning).waitFor({ state: 'hidden', timeout: 6000 });
    return `the signal was gone ${times} times, abilities were used ${uses.join(' and ')} times`;
  });

  for (const cable of [far, shaky]) cable.delay = { ms: 20, jitter: 5 };

  await check('+', 'An ability goes on where it was when the line broke', async () => {
    await two.until('its ability to be ready', () => two.cooldown === 0, 10_000);
    await two.pressAbility();
    await one.until("Player 2's sprint", () => one.match!.motion[1][8] > 0, 1000);
    await pause(600);
    shaky.cut();
    await one.until('the pause', () => one.room!.phase === 'paused', 3000);
    await pause(500);
    const before = structuredClone(one.match!.motion[1]);
    assert(before[8] > TICK_RATE, 'The sprint was already over');
    shaky.restore();
    await two.until('its way back', () => two.room?.pause?.resumesAt, 6000);
    assert(equal(two.match!.motion[1], before), `Player 2 comes back as ${two.match!.motion[1]} instead of ${before}`);
    await two.until('the match to go on', () => two.room!.phase === 'playing', 6000);
    await two.until('the sprint to go on', () => two.busy < before[8] && two.busy > 0, 1000);
    await two.sees('.hud__ability[data-state="waiting"]', 'that its ability is not ready again');
    return `${(before[8] / TICK_RATE).toFixed(1)} s of the sprint were left, and still are`;
  });

  await check('+', 'Without internet the page says so, and it is back at once when there is some', async () => {
    await device.setOffline(true);
    shaky.cut();
    await two.reads('.cover[open] p', 'Your device has no internet.');
    await two.reads('.cover__note', /^You have [1-6] more seconds? to come back\.$/);
    await two.shot('unstable-offline');
    await one.reads('.banner:not([hidden]) .banner__title', 'Ben lost connection');
    await pause(1800);
    shaky.restore();
    await device.setOffline(false);
    const from = performance.now();
    await two.until('its way back', () => two.room?.pause?.resumesAt, 3000);
    const took = performance.now() - from;
    assert(took < 900, `It takes ${(took / 1000).toFixed(1)} s to come back`);
    for (const player of both) await player.until('the match to go on', () => player.room!.phase === 'playing', 6000);
    assert(!(await two.page.locator('.cover').isVisible()), 'The message stays');
    await assertSameMatch(one, two);
    await pause(300);
    await assertSamePicture(one, two);
    return `${(took / 1000).toFixed(1)} s after the internet`;
  });

  await check('+', 'Nobody is stuck without internet', async () => {
    await device.setOffline(true);
    shaky.cut();
    // Offered after a while, because most interruptions are shorter.
    await two.click('Leave match', '.cover');
    await two.reads('.menu__status', 'No internet. You can still play against a bot.');
    await two.click('Solo vs bot', '.menu');
    await two.page.locator('.dialog[open] .choice', { hasText: 'Easy' }).click();
    await two.reads('.timer', '2:59', 9000);
    await one.until('the result', () => one.result, (GRACE_SECONDS + 5) * 1000);
    assert(one.result!.winner === 0 && one.result!.reason === 'forfeit', 'Player 1 does not win');
    shaky.restore();
    await device.setOffline(false);
    await two.page.keyboard.press('Escape');
    await two.click('Leave match', '.dialog[open]');
    await two.click('Yes, leave', '.dialog[open]');
    await two.sees('.menu__status[data-state="online"]', 'the connected menu', 15_000);
    const board = await two.board('This browser');
    assert(board.length === 2 && board.some((line) => /^Ben \| You \| .* \| 0 of 1$/.test(line)), `The leaderboard says "${board.join('", "')}"`);
    noProblems(both);
    return 'they can leave, and play against a bot meanwhile';
  });
};

/* -------------------------------------------------------------- quick match */

export const quick: Scenario = async (env, check, players) => {
  const [one, two] = await twoPlayers(env, players);
  await check('+', 'Quick match pairs two waiting players', async () => {
    await one.click('Quick match', '.menu');
    await one.sees('.dialog[open] .search__time', 'the search');
    await pause(1200);
    assert(!one.room, 'A player was matched with nobody else around');
    // Someone who stopped searching must not be picked.
    await one.click('Cancel', '.dialog[open]');
    await pause(200);
    await two.click('Quick match', '.menu');
    await pause(800);
    assert(!two.room, 'A player was matched with someone who had stopped searching');
    await one.click('Quick match', '.menu');
    for (const player of [one, two]) {
      await player.sees('.lobby', 'the lobby');
      await player.reads('.ticket__title', 'Quick match');
    }
    assert(one.room!.code === two.room!.code && one.playerId !== two.playerId, 'The players are not in the same room');
  });
  await check('+', 'Leaving the lobby is noticed', async () => {
    const [host, guest] = one.slot === 0 ? [one, two] : [two, one];
    await host.click('Leave', '.lobby');
    await host.sees('.menu', 'the menu');
    await guest.until('the place to be free', () => guest.room!.members.filter(Boolean).length === 1, 2000);
    await guest.reads('.lobby__hint', /left/);
    noProblems([one, two]);
  });
};

/* ------------------------------------------------------------------- mobile */

export const mobile: Scenario = async (env, check, players) => {
  const { userAgent } = devices['Pixel 7']!;
  const upright = { width: 390, height: 760 };
  const [one, two] = await twoPages(env, players, { viewport: upright, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent });

  /** Every control has to be fully on the page, or inside a part that scrolls. */
  const fits = async (player: Player, screen: string): Promise<void> => {
    const outside = await player.page.evaluate(() => {
      const scope = document.querySelector('dialog[open]') ?? document.body;
      const width = document.documentElement.clientWidth;
      const problems = document.documentElement.scrollWidth > width ? ['the page scrolls sideways'] : [];
      for (const element of scope.querySelectorAll<HTMLElement>('button, input, .panel, .timer, .seat, .ticket, .tile')) {
        if (!element.checkVisibility() || element.closest('.offscreen')) continue;
        const { left, right, top, bottom } = element.getBoundingClientRect();
        const scrolls = element.closest('.dialog__body');
        if (left < -1 || right > width + 1 || (!scrolls && (top < -1 || bottom > innerHeight + 1))) problems.push(`${element.className || element.tagName} "${element.textContent}" is cut off`);
      }
      return problems;
    });
    assert(outside.length === 0, `${screen}: ${outside.join('; ')}`);
  };

  await check('20', 'A phone that is held upright gets the advice to turn it', async () => {
    const hint = (player: Player) => player.page.locator('.dialog--turn');
    for (const player of [one, two]) await player.reads('.dialog--turn[open] .dialog__title', 'Play in landscape');
    await fits(one, 'The advice');
    await one.shot('mobile-advice');
    // Doing it is the best answer.
    await two.page.setViewportSize({ width: 760, height: 390 });
    await hint(two).waitFor({ state: 'hidden' });
    await two.page.setViewportSize(upright);
    await hint(one).getByRole('button', { name: /^(Not now|Got it)$/ }).tap();
    await one.page.reload();
    await one.sees('.menu__status[data-state="online"]', 'the connected menu');
    await pause(300);
    assert(!(await hint(one).isVisible()), 'The advice comes again and again');
    await enterNames([one, two]);
  });

  await check('20', 'Menu, windows and lobby fit on a phone', async () => {
    await fits(one, 'Menu');
    for (const name of ['Play online', 'Solo vs bot', 'Leaderboard', 'How to play', 'Settings']) {
      await one.page.locator('.menu').getByRole('button', { name, exact: true }).tap();
      await one.sees('.dialog[open]', name);
      await pause(200);
      await fits(one, name);
      await one.page.locator('.dialog[open]').getByRole('button', { name: 'Close' }).tap();
    }
    await one.page.locator('.menu .me__face').tap();
    await one.page.locator('.tile', { hasText: 'Lion' }).tap();
    await one.reads('.choose__name', 'Lion');
    await pause(200);
    await fits(one, 'Characters');
    await one.shot('mobile-characters');
    await one.page.locator('.choose__done').tap();
    await one.page.locator('.corner').tap();
    await one.sees('.sound', 'the volume controls');
    await fits(one, 'Sound');
    await one.page.locator('.corner').tap();
    await intoMatchByTouch();
  });

  async function intoMatchByTouch(): Promise<void> {
    const tap = (player: Player, inside: string, name: string) => player.page.locator(inside).getByRole('button', { name, exact: true }).tap();
    await tap(one, '.menu', 'Create private room');
    await one.sees('.lobby', 'the lobby');
    await fits(one, 'Lobby');
    await tap(two, '.menu', 'Join room');
    await two.page.locator('.code-input').fill(one.room!.code);
    await tap(two, '.dialog[open]', 'Join room');
    await two.sees('.lobby', 'the lobby');
    await tap(two, '.lobby', 'Ready');
    await one.sees('.seat--1 .stamp', "Player 2's ready stamp");
    await fits(one, 'Lobby with two players');
    await tap(one, '.lobby', 'Ready');
    await Promise.all([one, two].map((player) => player.until('the match to begin', () => player.room?.phase === 'playing', 12_000)));
  }

  await check('20', 'Upright: the arena on top, controls below', async () => {
    await fits(one, 'Match');
    const camera = await one.camera();
    const deck = (await one.page.locator('.touch').boundingBox())!;
    const front = one.onPage(camera, { col: 0, row: GRID_ROWS - 0.5 });
    assert(front.y < deck.y, 'The controls cover the arena');
    const me = one.onPage(camera, one.tile());
    assert(me.x > 20 && me.x < 370, 'The own player is outside the picture');
    await one.shot('mobile-upright');
  });

  await check('20', 'Playing by touch', async () => {
    const [{ col, row }] = [one.tile()];
    const up = 1;
    await one.thumb(up);
    await one.until('its player to walk up', () => one.tile().row <= row - 2, 3000);
    await one.thumb('lift');
    await pause(250);
    const { y } = one.position();
    await pause(250);
    assert(one.position().y === y, 'The player keeps walking after the thumb is lifted');
    assert(one.tile().col === col, 'The player went sideways');
    await one.page.locator('.touch__bomb').tap();
    await one.until('its bomb', () => one.of('bomb-placed').length === 1, 1500);
    await two.until("the opponent's bomb", () => two.of('bomb-placed').length === 1, 1500);
  });

  await check('20', 'The ability has a button of its own', async () => {
    assert(!(await one.page.locator('.hud__ability').isVisible()), 'There are two buttons for the same ability');
    await one.until('its ability to be ready', () => one.cooldown === 0, 8000);
    // A roar is only of use when there is a bomb to blow out.
    await one.sees('.touch__ability[data-state="idle"]', 'that there is nothing to roar at');
    const { bomb } = [...one.of('bomb-placed')].at(-1)!;
    await one.until('the fire to go out', () => one.clock > bomb.detonatesAt + 700, 5000);
    await one.page.locator('.touch__bomb').tap();
    await one.until('its second bomb', () => one.of('bomb-placed').length === 2, 1500);
    await one.sees('.touch__ability[data-state="ready"]', 'that it can roar now');
    await one.shot('mobile-ability');
    await one.page.locator('.touch__ability').tap();
    await two.until('the bomb to be blown out', () => two.of('bombs-blown-out').length === 1, 1500);
    await assertSameMatch(one, two);
    assert(one.match!.bombs.length === 0, 'The bomb is still there');
    await one.sees('.touch__ability[data-state="waiting"] .ability__seconds', 'how long it has to wait now');
    return 'a roar blows out the bomb';
  });

  await check('20', 'Sideways: the arena in the middle, controls at the edges', async () => {
    await one.page.setViewportSize({ width: 760, height: 360 });
    await pause(400);
    await fits(one, 'Match sideways');
    const camera = await one.camera();
    const stick = (await one.page.locator('.stick').boundingBox())!;
    const bomb = (await one.page.locator('.touch__bomb').boundingBox())!;
    const row = GRID_ROWS - 1;
    const [left, right] = [one.onPage(camera, { col: -0.5, row }), one.onPage(camera, { col: GRID_COLS - 0.5, row })];
    assert(left.x >= stick.x + stick.width - 1 && right.x <= bomb.x + 1, 'The controls cover the arena');
    await one.shot('mobile-sideways');
  });

  await check('20', 'The result fits upright and sideways', async () => {
    await two.page.locator('.cluster__menu').tap();
    await two.sees('.dialog[open]', 'the menu');
    await two.page.getByRole('button', { name: 'Leave match' }).tap();
    await two.reads('.settings__warning', /Your opponent wins/);
    await two.page.getByRole('button', { name: 'Yes, leave' }).tap();
    await two.sees('.menu', 'the menu after leaving');
    await one.sees('.results', 'the result screen');
    await pause(400);
    await fits(one, 'Result sideways');
    await one.page.setViewportSize({ width: 390, height: 760 });
    await pause(300);
    await fits(one, 'Result upright');
    await one.shot('mobile-result');
    await two.sees('.menu', 'the menu a moment later');
    noProblems([one, two]);
  });
};

/* --------------------------------------------------------------------- solo */

export const solo: Scenario = async (env, check, players) => {
  const player = await env.player('Solo player');
  players.push(player);
  const { page, cable } = player;
  const field = page.locator('.menu .field__input');
  await field.fill('Ana');
  await field.blur();

  const timer = (): Promise<string> => player.text('.timer');
  const goesOn = (from: string): Promise<void> => player.reads('.timer', new RegExp(`^(?!${from}$)`), 6000);
  const forgetSteps = (): Promise<unknown> => page.evaluate(() => (window.__tags.length = 0));
  /** What someone has walked, read from their name tag. The player starts on the left, the bot on the right. */
  const steps = async (who: 'player' | 'bot'): Promise<{ distance: number; largest: number }> => {
    const path = await page.evaluate((isLeft) => window.__tags.filter(({ x }) => x < 0 === isLeft), who === 'player');
    const lengths = path.slice(1).map(({ x, z }, i) => Math.hypot(x - path[i]!.x, z - path[i]!.z));
    return { distance: lengths.reduce((sum, length) => sum + length, 0), largest: Math.max(0, ...lengths) };
  };
  /** Stands on own bombs until the match is over. */
  const lose = async (): Promise<string> => {
    const end = Date.now() + 40_000;
    while (!(await page.locator('.results').isVisible())) {
      assert(Date.now() < end, 'The match does not end');
      await player.pressBomb();
      await pause(100);
    }
    const title = await player.text('.results__title');
    assert(/^((Easy|Normal) bot wins!|You win!|Draw!)$/.test(title), `The result says "${title}"`);
    return title;
  };
  const pickBot = (name: string): Promise<void> => page.locator('.dialog[open] .choice', { hasText: name }).click();
  const beginsNew = async (bot: string): Promise<void> => {
    await player.sees('.hud', 'the match');
    await player.reads('.panel--0 .panel__name', 'Ana');
    await player.reads('.panel--1 .panel__name', bot);
    await player.reads('.timer', '3:00');
    assert((await hearts(player, 0)) === 3 && (await hearts(player, 1)) === 3, 'Someone does not have all lives');
  };

  await page.locator('.menu .me__face').click();
  await player.pick('Tiger');

  await check('+', cable ? 'Solo mode works without a connection to the server' : 'Solo mode starts', async () => {
    if (cable) {
      cable.cut();
      await player.sees('.menu__status[data-state="busy"]', 'the lost connection');
      assert(await page.locator('.menu').getByRole('button', { name: 'Quick match' }).isDisabled(), 'Online play is offered without a connection');
    }
    await player.click('Solo vs bot', '.menu');
    await pickBot('Normal');
    await beginsNew('Normal bot');
    assert(!(await page.locator('.signal').isVisible()), 'The match shows a connection that it does not have');
    await player.camera();
    await player.reads('.timer', '2:59', 8000);
  });

  await check('+', 'The player walks by keys, and the bot by itself', async () => {
    await forgetSteps();
    await player.steer(Dir.Up);
    await pause(500);
    await player.steer(Dir.None);
    await pause(200);
    const mine = await steps('player');
    assert(mine.distance > 1 && mine.distance < 2.6, `The player walked ${mine.distance.toFixed(2)} tiles in half a second`);
    let its = await steps('bot');
    for (let i = 0; i < 60 && its.distance < 1; i++) {
      await pause(200);
      its = await steps('bot');
    }
    assert(its.distance >= 1, 'The bot does not move');
    for (const { largest } of [mine, its]) assert(largest < 0.3, `Someone jumps by ${largest.toFixed(2)} tiles`);
    await player.shot('solo-match');
  });

  await check('+', 'The ability works alone as well', async () => {
    const dial = (state: string): Promise<void> => player.sees(`.hud__ability[data-state="${state}"]`, `an ability that is ${state}`, 9000);
    await dial('ready');
    await page.keyboard.press('e');
    await dial('waiting');
    const { cooldownMs } = DEFAULT_RULES.abilities.tiger;
    await player.reads('.hud__ability .ability__seconds', String(cooldownMs / 1000));
    return `ready again after ${cooldownMs / 1000} s`;
  });

  await check('+', 'A solo match can be paused', async () => {
    await page.keyboard.press('Escape');
    await player.reads('.dialog[open] .dialog__title', 'Paused');
    const at = await timer();
    await forgetSteps();
    await pause(1500);
    assert((await timer()) === at, 'The clock runs during the pause');
    for (const who of ['player', 'bot'] as const) assert((await steps(who)).distance < 0.01, `The ${who} moves during the pause`);
    await player.click('Continue', '.dialog[open]');
    const from = performance.now();
    await goesOn(at);
    return `goes on after ${((performance.now() - from) / 1000).toFixed(1)} s`;
  });

  await check('+', 'Looking at another tab pauses a solo match', async () => {
    const at = await timer();
    await page.evaluate(() => window.__setHidden(true));
    await pause(1500);
    await page.evaluate(() => window.__setHidden(false));
    await player.reads('.dialog[open] .dialog__title', 'Paused');
    await pause(300);
    const now = await timer();
    const seconds = (time: string): number => Number(time.split(':')[0]) * 60 + Number(time.split(':')[1]);
    assert(seconds(at) - seconds(now) <= 1, `The clock went from ${at} to ${now} in the meantime`);
    await player.click('Continue', '.dialog[open]');
    await goesOn(now);
  });

  await check('+', 'After a solo match, there is another one', async () => {
    const titles = [await lose()];
    await player.click('Play again', '.results');
    await beginsNew('Normal bot');
    titles.push(await lose());
    await player.reads('.results__series', /^Matches won: \d to \d/);
    await player.shot('solo-result');
    await player.click('Change bot', '.results');
    await pickBot('Easy');
    await beginsNew('Easy bot');
    return `"${titles.join('" and "')}"`;
  });

  await check('+', 'Leaving a solo match leads back to online play', async () => {
    cable?.restore();
    // An invite that is opened during the match waits until it is over.
    await page.evaluate(() => (location.hash = 'room=ABCDEF'));
    await player.reads('.notice', /as soon as you leave/);
    await page.keyboard.press('Escape');
    await player.click('Leave match', '.dialog[open]');
    await player.click('Yes, leave', '.dialog[open]');
    await player.sees('.menu', 'the menu');
    await player.sees('.menu__status[data-state="online"]', 'the connected menu', 15_000);
    await player.sees('.dialog[open] .code-input', 'the invite');
    assert((await page.locator('.dialog[open] .code-input').inputValue()) === 'ABCDEF', 'The invite has lost its code');
    await page.keyboard.press('Escape');
    await player.click('Create private room', '.menu');
    await player.sees('.lobby', 'the lobby');
    await player.click('Leave', '.lobby');
    await player.sees('.menu', 'the menu');
  });

  await check('+', 'Scores and names stay in the browser', async () => {
    const before = await player.board('This browser');
    assert(before.length === 2, `The leaderboard has ${before.length} lines`);
    for (const line of [/^Ana \| You \| [\d,]+ \| \d of 2$/, /^Normal bot \| Bot \| [\d,]+ \| \d of 2$/]) {
      assert(before.some((shown) => line.test(shown)), `The leaderboard says "${before.join('", "')}"`);
    }
    await player.shot('solo-menu');
    await page.reload();
    await player.sees('.menu__status[data-state="online"]', 'the connected menu');
    assert(equal(await player.board('This browser'), before), 'The leaderboard is different after loading the page again');
    // Matches against a bot are worth nothing on the list for everyone.
    assert(!(await player.board('Everyone')).some((line) => line.includes('| You |')), 'A solo match counts for everyone');
    assert((await field.inputValue()) === 'Ana', 'The name is gone');
    // Next to each other, two windows are two players.
    const second = await page.context().newPage();
    await second.goto(env.pageUrl);
    await second.locator('.menu__status[data-state="online"]').waitFor();
    const name = await second.locator('.menu .field__input').inputValue();
    assert(/^Player \d{3}$/.test(name), `The second window plays as "${name}"`);
    await second.close();
    noProblems([player]);
    return `"${before.join('", "')}"`;
  });
};

/* ------------------------------------------------------------ hosting, sound */

export const hosting: Scenario = async (env, check, players) => {
  const player = await env.player('Visitor');
  players.push(player);
  const { page } = player;
  const files: { url: string; caching: string | undefined }[] = [];
  page.on('response', (response) => {
    const url = response.url();
    if (url.startsWith('http') && !url.includes('/socket.io/')) files.push({ url, caching: response.headers()['cache-control'] });
  });
  /** Loads the page at an address. Every file has to come from there. */
  const visit = async (address: string): Promise<string> => {
    files.length = 0;
    await page.goto(address);
    await page.evaluate(() => document.fonts.ready);
    const outside = files.filter(({ url }) => !url.startsWith(new URL('.', address).href));
    assert(outside.length === 0, `Files from elsewhere: ${outside.map(({ url }) => url).join(', ')}`);
    assert(await page.evaluate(() => document.fonts.check('20px "Dela Gothic One"')), 'The title font is missing');
    noProblems([player]);
    return `${files.length} files, none missing`;
  };
  const isConnected = (): Promise<void> => player.sees('.menu__status[data-state="online"]', 'the connected menu', 60_000);

  await check('18', env.remote ? 'The page works at its public address' : 'The built page works at the root of a domain, as on Vercel', async () => {
    const summary = await visit(env.pageUrl);
    await isConnected();
    if (env.remote) return summary;
    // Files with a fingerprint in their name never change, so browsers may keep them.
    const named = files.filter(({ url }) => /-[\w-]{8}\.\w+$/.test(url));
    assert(named.length > 3 && named.every(({ caching }) => caching?.includes('immutable')), 'Browsers are not told to keep the files');
    return summary;
  });

  if (!env.remote) {
    const at = (path: string): string => new URL(path, env.pageUrl).href;
    const canPlayAlone = async (): Promise<void> => {
      assert(await page.locator('.menu').getByRole('button', { name: 'Quick match' }).isDisabled(), 'Online play is offered without a server');
      await player.click('Solo vs bot', '.menu');
      await page.locator('.dialog[open] .choice', { hasText: 'Easy' }).click();
      await player.sees('.hud', 'the match');
    };
    await check('18', 'It also works in a sub-folder, as on GitHub Pages', async () => {
      const summary = await visit(at(FOLDER));
      await isConnected();
      return summary;
    });
    await check('+', 'Before there is a server, the page says so and solo mode works', async () => {
      await visit(at(ALONE));
      await player.reads('.menu__status', /no server address yet/);
      await canPlayAlone();
    });
    await check('+', 'A page that the server does not know says so and solo mode works', async () => {
      // The server only accepts "localhost". To a browser, this is another website.
      const address = new URL(env.pageUrl);
      address.hostname = '127.0.0.1';
      await visit(address.href);
      await player.reads('.menu__status', /does not accept players from this address/, 15_000);
      await canPlayAlone();
      await visit(env.pageUrl);
      await isConnected();
    });
    await check('19', 'The production server answers its health check and refuses other sites', async () => {
      const health = (await (await fetch(`${env.serverUrl}/health`)).json()) as { status: string };
      assert(health.status === 'ok', `The health check says ${JSON.stringify(health)}`);
      const accepted = async (origin: string): Promise<boolean> => {
        const socket = io(env.serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, extraHeaders: { origin }, auth: { protocol: PROTOCOL_VERSION, name: 'Test', character: 'tiger', token: null } });
        const result = await new Promise<boolean>((done) => {
          socket.on('session:ready', () => done(true));
          socket.on('connect_error', () => done(false));
        });
        socket.disconnect();
        return result;
      };
      assert(await accepted(new URL(env.pageUrl).origin), 'The game page itself is refused');
      assert(!(await accepted('https://evil.example')), 'Another website can use the server');
    });
  }

  await check('+', 'Sound plays after the first click, and can be adjusted and muted', async () => {
    /** The loudest moment within two seconds, after a change has settled. */
    const listen = async (): Promise<number> => {
      await pause(700);
      let loudest = 0;
      for (let i = 0; i < 20; i++) {
        await pause(100);
        loudest = Math.max(loudest, await player.loudness());
      }
      return loudest;
    };
    const isSilent = (level: number): boolean => level < 0.0005;
    assert((await player.loudness()) === 0, 'Sound plays before the first click');
    await page.locator('.corner').click();
    await player.sees('.sound', 'the volume controls');
    const slider = page.locator('.sound').getByRole('slider', { name: 'Music' });
    const mute = page.locator('.sound').getByRole('switch', { name: 'Mute everything' });
    const before = await listen();
    assert(before > 0.005, `The music is silent (${before.toFixed(4)})`);
    await slider.press('Home');
    assert(isSilent(await listen()), 'The music can still be heard at volume 0');
    await slider.press('End');
    const full = await listen();
    assert(full > before * 1.2, 'Turning the music up does not make it louder');
    await page.keyboard.press('m');
    assert(await mute.isChecked(), 'The M key does not mute');
    assert(isSilent(await listen()), 'Muting leaves some sound');
    await page.keyboard.press('m');
    assert(!(await mute.isChecked()) && (await listen()) > 0.005, 'The sound does not come back');
    // The settings show the same volumes, and can mute as well.
    await player.click('Settings', '.menu');
    assert(!(await page.locator('.sound').isVisible()), 'The volume controls stay open');
    const settings = page.locator('.dialog--settings');
    assert((await settings.getByRole('slider', { name: 'Music' }).inputValue()) === '100', 'The settings show another volume');
    await settings.getByRole('switch', { name: 'Mute everything' }).click();
    assert(isSilent(await listen()), 'Muting in the settings leaves some sound');
    const decibels = (level: number): string => `${(20 * Math.log10(level)).toFixed(0)} dB`;
    return `music at ${decibels(before)}, turned up to ${decibels(full)}`;
  });

  await check('+', 'Only the newest tab plays, and the older one can take over again', async () => {
    const [second] = await Promise.all([player.page.waitForEvent('popup'), player.page.evaluate(() => void window.open(location.href))]);
    await second.locator('.menu__status[data-state="online"]').waitFor({ timeout: 10_000 });
    // It has remembered the volume and that everything is muted.
    assert((await second.locator('.dialog--settings input[type="range"]').first().inputValue()) === '100', 'The volume was not remembered');
    assert(await second.locator('.dialog--settings [role="switch"]').first().isChecked(), 'Muting was not remembered');
    await player.reads('.cover__box p', /another tab/);
    // The settings are still open from before. The message has to be in front of them.
    await player.sees('.dialog--settings[open]', 'the settings');
    await player.page.keyboard.press('Escape');
    await player.page.keyboard.press('Escape');
    await player.click('Play here instead', '.cover');
    await player.sees('.menu__status[data-state="online"]', 'the connected menu');
    await second.locator('.cover').waitFor({ timeout: 4000 });
    await second.close();
  });

  await check('+', 'Graphics adapt to a weak computer', async () => {
    const weak = await env.player('Weak computer', { viewport: { width: 1100, height: 620 }, deviceScaleFactor: 2 });
    players.push(weak);
    const sharpness = (): Promise<number> => weak.page.evaluate(() => document.querySelector('canvas')!.width / innerWidth);
    const cdp = await weak.page.context().newCDPSession(weak.page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 12 });
    let now = await sharpness();
    for (let i = 0; i < 40 && now === 2; i++) {
      await pause(400);
      now = await sharpness();
    }
    assert(now < 2, 'The picture stays as detailed as before');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await weak.click('Settings', '.menu');
    await weak.page.locator('.segments').getByText('High', { exact: true }).click();
    await pause(300);
    assert((await sharpness()) === 2, 'Choosing "High" by hand does not work');
    return `from 2 to ${now} pixels per point`;
  });
};
