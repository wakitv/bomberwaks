import { devices } from 'playwright-core';
import { io } from 'socket.io-client';
import { DEFAULT_RULES, DIR_DELTA, Dir, PROTOCOL_VERSION, TICK_RATE, seededRandom, slotsOf, type GridPos, type PlayerSlot, type PowerUpKind } from '@bomberwaks/shared';
import { ALONE, FOLDER, GRACE_SECONDS, LINKS, type Environment } from './Environment';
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
      await player.page.getByRole('button', { name: `I am ${names[i]}` }).click();
    }),
  );
}

async function twoPlayers(env: Environment, players: Player[]): Promise<[Player, Player]> {
  const pair = await twoPages(env, players);
  await enterNames(pair);
  return pair;
}

/** From the menu into a running match, through a private room. */
async function intoMatch([one, two]: [Player, Player], characters?: [string, string]): Promise<void> {
  if (characters) {
    await Promise.all(
      [one, two].map(async (player, i) => {
        await player.page.locator('.menu .me__face').click();
        await player.pick(characters[i]!);
      }),
    );
  }
  await one.click('Create room', '.menu');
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
    const { cols, rows } = one.match!.map;
    for (const slot of [0, 1] as const) {
      const { x, y } = one.position(slot);
      const away = Math.min(...tags.map((tag) => Math.hypot(tag.x - (x - (cols - 1) / 2), tag.z - (y - (rows - 1) / 2))));
      assert(away < 0.02, `${viewer.label}'s page shows Player ${slot + 1} ${away.toFixed(2)} tiles away from where they are`);
    }
  }
}

async function seesWholeArena(player: Player): Promise<void> {
  const camera = await player.camera();
  const { width, height } = player.page.viewportSize()!;
  const { cols, rows } = player.match!.map;
  const bar = (await player.page.locator('.hud__bar').boundingBox())!;
  for (const col of [-0.5, cols - 0.5]) {
    for (const row of [-0.5, rows - 0.5]) {
      const { x, y } = player.onPage(camera, { col, row });
      assert(x > 0 && x < width && y > bar.height && y < height, `${player.label} cannot see the corner at column ${col}, row ${row}`);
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
    await one.click('Create room', '.menu');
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
    await one.click('Choose character', '.lobby');
    await one.pick('Cat');
    await two.click('Choose character', '.lobby');
    assert((await two.page.locator('.choose .tile').count()) === 10, 'There are not ten characters');
    await two.pick('Gorilla');
    for (const player of both) {
      assert(!(await player.page.locator('.lobby').getByRole('button', { name: 'Choose character' }).isVisible()), 'A character can be picked again');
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
      // A computer has room for the whole arena.
      await seesWholeArena(player);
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

  await check('7', 'A key that is already down when a menu closes counts at once', async () => {
    const { keyboard } = one.page;
    await keyboard.press('Escape');
    await one.sees('.dialog[open]', 'the menu');
    await keyboard.down('KeyS');
    await keyboard.press('Escape');
    await one.page.locator('.dialog[open]').waitFor({ state: 'hidden' });
    // A key that is held repeats all the time.
    let isHeld = true;
    const holding = (async () => {
      for (; isHeld; await pause(35)) await keyboard.down('KeyS');
    })();
    await one.until('its player to walk down', () => one.tile().row === 9, 1500).finally(() => (isHeld = false));
    await holding;
    await keyboard.up('KeyS');
    await one.walk([{ col: 0, row: 8 }]);
    await two.until('it to come back', () => same(two.tile(0), { col: 0, row: 8 }), 1000);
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
    const { matchId, map } = one.match!;
    await one.click('Rematch', '.results');
    await two.reads('.results__hint', /^Ana wants a rematch! You have 1[2-5] seconds to accept\.$/);
    await two.click('Rematch', '.results');
    const names = await Promise.all(both.map(async (player) => {
      const name = player.page.locator('.count--word').filter({ hasText: /^(Lantern Island|Sunny Beach|Frosty Peak)$/ });
      await name.waitFor({ timeout: 5000 });
      await player.reads('.hud__note', /^Catch the others in the fire/);
      return name.textContent();
    }));
    for (const player of both) {
      await player.until('a new match', () => player.match!.matchId !== matchId && player.room?.phase === 'playing', 12_000);
      await player.sees('.hud', 'the match');
      assert(player.match!.stats.every(({ lives, score }) => lives === 3 && score === 0), 'Lives or scores were not reset');
      assert(same(player.tile(0), { col: 0, row: 10 }) && same(player.tile(1), { col: 12, row: 0 }), 'The players are not back at their corners');
    }
    assert(equal(one.room!.series.wins, [1, 0]), 'The first win was not counted');
    const place = one.match!.map.place;
    assert(place !== map.place, `The rematch is at the same place, ${place}`);
    assert(two.match!.map.place === place && equal(names[0], names[1]), `One player is at ${names[0]}, and the other at ${names[1]}`);
    const { ground, tunnels } = one.match!.map;
    assert(equal([ground, tunnels], [two.match!.map.ground, two.match!.map.tunnels]), 'The special of the place is not the same on both screens');
    const has = { lanterns: tunnels.rows.length + tunnels.cols.length > 0, beach: ground.includes(2), snow: ground.includes(1) }[place];
    const says = { lanterns: 'Tunnel', beach: 'Water', snow: 'Ice' }[place];
    assert(has, `There is nothing special at "${place}"`);
    for (const player of both) await player.reads('.hud__note', new RegExp(`^${says}`));
    return `from "${map.place}" to ${names[0]}`;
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
      assert(equal(scores, scores.toSorted((a, b) => b - a)), 'The highest score is not first');
    }
    const place = await one.page.locator('.board__place').textContent();
    assert(/^You are number \d+ of \d+\.$/.test(place ?? ''), `Player 1 reads "${place}"`);
    return `"${expected(visitor).join('", "')}"`;
  });

  if (visitor.cable) {
    await check('+', 'The top players are still there after the server has started anew', async () => {
      // The server collects what it writes for a moment.
      const isSaved = (): boolean => names.every((name) => [...env.database.hash.values()].some((line) => line.includes(JSON.stringify(name))));
      for (let i = 0; i < 300 && !isSaved(); i++) await new Promise((done) => setTimeout(done, 100));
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
  });

  await check('17', 'Without an answer to a rematch, everyone goes back to the main menu', async () => {
    const from = performance.now();
    await one.click('Rematch', '.results');
    await one.reads('.results__hint', /^Waiting for .+ to accept\. Back to the main menu in 1[2-5] seconds\.$/);
    await two.reads('.results__hint', /wants a rematch! You have 1[2-5] seconds to accept\.$/);
    await one.shot('rematch-waiting');
    for (const player of [one, two]) {
      await player.sees('.menu', 'the main menu', 20_000);
      await player.reads('.notice', 'Not everyone accepted the rematch, so you are back in the main menu.');
    }
    await one.shot('rematch-declined');
    noProblems([one, two]);
    return `after ${((performance.now() - from) / 1000).toFixed(0)} s`;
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
    const worst = jumps.filter(({ step }) => step > 0.25).map(({ step, ms }) => `${step.toFixed(2)} tiles in ${ms.toFixed(0)} ms`);
    assert(largest < 0.3, `Player 1 jumps by ${largest.toFixed(2)} tiles at "${two.match!.map.place}": ${worst.join(', ')}`);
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
    await two.reads('.menu__status', 'No internet. Trying again.');
    assert(await two.page.locator('.menu').getByRole('button', { name: 'Quick match' }).isDisabled(), 'Online play is offered without internet');
    await one.until('the result', () => one.result, (GRACE_SECONDS + 5) * 1000);
    assert(one.result!.winner === 0 && one.result!.reason === 'forfeit', 'Player 1 does not win');
    shaky.restore();
    await device.setOffline(false);
    await two.sees('.menu__status[data-state="online"]', 'the connected menu', 15_000);
    const board = await two.board('This browser');
    assert(board.length === 2 && board.some((line) => /^Ben \| You \| .* \| 0 of 1$/.test(line)), `The leaderboard says "${board.join('", "')}"`);
    noProblems(both);
    return 'they can leave, and come back to the menu';
  });
};

/* ------------------------------------------------------------- first person */

/** Which way the camera looks: 1 for along the axis, 0 for across. */
async function sight(player: Player): Promise<{ x: number; z: number; height: number; toPlayer: number }> {
  const { view, position } = await player.camera();
  const { cols, rows } = player.match!.map;
  const { x, y } = player.position();
  const flat = Math.hypot(view[2]!, view[10]!);
  return { x: -view[2]! / flat, z: -view[10]! / flat, height: position.y, toPlayer: Math.hypot(position.x - (x - (cols - 1) / 2), position.z - (y - (rows - 1) / 2)) };
}

export const eyes: Scenario = async (env, check, players) => {
  const sideways = { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const [one, two] = await Promise.all([env.player('Player 1', { view: 'default' }), env.player('Player 2', { view: 'eyes', ...sideways })]);
  players.push(one, two);
  await enterNames([one, two]);
  await intoMatch([one, two], ['Tiger', 'Panda']);
  const { keyboard, mouse } = one.page;
  const looks = async (player: Player, x: number, z: number): Promise<void> => {
    const seen = await sight(player);
    assert(Math.abs(seen.x - x) < 0.05 && Math.abs(seen.z - z) < 0.05, `${player.label} looks towards ${seen.x.toFixed(2)}, ${seen.z.toFixed(2)} instead of ${x}, ${z}`);
  };
  const hold = async (key: string, done: () => boolean, what: string): Promise<void> => {
    await keyboard.down(key);
    await one.until(what, done, 2000).finally(() => keyboard.up(key));
    await pause(700);
  };

  await check('+', 'Whoever wants to can see the arena through the eyes of their character', async () => {
    await seesWholeArena(one);
    await keyboard.press('v');
    await pause(1200);
    for (const player of [one, two]) {
      const { height, toPlayer } = await sight(player);
      assert(height > 1.3 && height < 1.7 && toPlayer < 1, `${player.label}'s camera is ${height.toFixed(2)} high, and ${toPlayer.toFixed(2)} from the player`);
      await player.sees('.minimap', 'the map of the arena');
      await player.shot('eyes-start');
    }
    // Along the open floor, although both of them stand in a corner.
    const { x, z } = await sight(one);
    assert((x > 0.99 || z < -0.99) && one.tile().col === 0, `Player 1 looks at a wall: ${x.toFixed(2)}, ${z.toFixed(2)}`);
  });

  await check('+', 'Forward is where the player looks, and back does not turn them around', async () => {
    const { col, row } = one.tile();
    const { x, z } = await sight(one);
    await hold('KeyW', () => !same(one.tile(), { col, row }), 'its player to walk forward');
    const now = one.tile();
    assert(Math.sign(now.col - col) === Math.round(x) && Math.sign(now.row - row) === Math.round(z), `Player 1 walked to column ${now.col}, row ${now.row}`);
    await looks(one, Math.round(x), Math.round(z));
    await hold('KeyS', () => same(one.tile(), { col, row }), 'its player to walk back');
    await looks(one, Math.round(x), Math.round(z));
    await two.until('it to come back', () => same(two.tile(0), { col, row }), 1000);
  });

  await check('+', 'Left and right turn, and dragging looks around', async () => {
    const { x, z } = await sight(one);
    const [ahead, across] = [Math.round(x), Math.round(z)];
    for (const [key, turnedX, turnedZ] of [['KeyA', across, -ahead], ['KeyD', ahead, across]] as const) {
      // Long enough to be noticed, too short to get far.
      await keyboard.press(key, { delay: 60 });
      await pause(800);
      await looks(one, turnedX, turnedZ);
    }
    // More than half of a quarter turn to the right.
    await mouse.move(500, 300);
    await mouse.down();
    await mouse.move(700, 300, { steps: 8 });
    await pause(150);
    const turning = await sight(one);
    assert(Math.abs(turning.x) > 0.2 && Math.abs(turning.z) > 0.2, 'Dragging does not look around');
    await mouse.up();
    await pause(800);
    await looks(one, -across, ahead);
    await keyboard.press('KeyA', { delay: 60 });
    await pause(800);
    await looks(one, ahead, across);
  });

  await check('+', 'On a phone, the stick walks and a finger on the arena looks around', async () => {
    const { x, z } = await sight(two);
    const { col, row } = two.tile();
    await two.thumb(Dir.Up);
    await two.until('its player to walk forward', () => !same(two.tile(), { col, row }), 2000).finally(() => two.thumb('lift'));
    const now = two.tile();
    assert(Math.sign(now.col - col) === Math.round(x) && Math.sign(now.row - row) === Math.round(z), `Player 2 walked to column ${now.col}, row ${now.row}`);
    const touch = await two.page.context().newCDPSession(two.page);
    const at = (px: number): { x: number; y: number }[] => [{ x: px, y: 200 }];
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(500) });
    for (let px = 520; px <= 680; px += 20) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(px) });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await pause(900);
    await looks(two, -Math.round(z), Math.round(x));
  });

  await check('+', 'A hit turns the edge of the picture red, and V shows the arena from above', async () => {
    await loseLife(one);
    await one.glimpses('.edge--hurt', 'the red edge');
    await one.shot('eyes-hurt');
    await keyboard.press('v');
    await pause(900);
    await seesWholeArena(one);
    assert(!(await one.page.locator('.minimap').isVisible()), 'The small map is still there');
    // The keys are directions on the map again.
    const { col, row } = one.tile();
    const [key, there] = one.isOpen({ col: col + 1, row }) ? (['KeyD', { col: col + 1, row }] as const) : (['KeyW', { col, row: row - 1 }] as const);
    await hold(key, () => same(one.tile(), there), 'its player to walk on the map');
    await one.page.locator('.cluster__view').click();
    await pause(900);
    assert((await sight(one)).height < 1.7, 'The button does not bring the first person back');
  });

  await check('+', 'The name of a new power-up appears in large letters', async () => {
    const wayToOne = (): GridPos[] | null => one.pathTo((tile) => one.match!.powerUps.some((powerUp) => same(powerUp, tile)));
    await keyboard.press('v');
    for (let round = 0; round < 12 && !wayToOne(); round++) {
      // Now and then the script steps past the tile it had in mind. Then it starts over from where it is.
      await one.breakCrates().catch(() => one.steer(Dir.None));
    }
    const way = wayToOne();
    assert(way, 'No power-up was found in 12 rounds');
    await one.walk(way.slice(0, -1));
    await keyboard.press('v');
    await pause(400);
    // The last step, as someone sees it who looks where the player faces.
    const compass = [Dir.Up, Dir.Right, Dir.Down, Dir.Left] as const;
    const [from, to] = [one.tile(), way.at(-1)!];
    const step = compass.findIndex((dir) => DIR_DELTA[dir].dx === to.col - from.col && DIR_DELTA[dir].dy === to.row - from.row);
    const key = ['KeyW', 'KeyD', 'KeyS', 'KeyA'][(step - compass.findIndex((dir) => dir === one.match!.motion[0][2]) + 4) % 4]!;
    await keyboard.down(key);
    await one.glimpses('.cry', 'the large letters').finally(() => keyboard.up(key));
    return one.text('.cry');
  });

  await check('+', 'When the match is decided, the camera shows both', async () => {
    while (one.stats.lives > 1) await loseLife(one);
    await one.placeBomb();
    await one.until('the end', () => one.result, 6000);
    await pause(1100);
    await one.shot('eyes-end');
    const { height, toPlayer } = await sight(one);
    assert(height > 2 && toPlayer > 2, 'The camera is still inside the player');
    await one.sees('.results', 'the result');
    noProblems(players);
  });
};

/* -------------------------------------------------------------- quick match */

export const quick: Scenario = async (env, check, players) => {
  const [one, two] = await twoPlayers(env, players);
  // Other scenarios have players who would be invited.
  await moveAway(env, [one, two]);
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
      await player.reads('.ticket__title', 'Quick match, 1 vs 1');
    }
    assert(one.room!.code === two.room!.code && one.playerId !== two.playerId, 'The players are not in the same room');
  });
  await check('+', 'Leaving the lobby is noticed', async () => {
    const [host, guest] = one.slot === 0 ? [one, two] : [two, one];
    await host.click('Leave', '.lobby');
    await host.sees('.menu', 'the menu');
    await guest.until('the place to be free', () => guest.room!.members.filter(Boolean).length === 1, 2000);
    await guest.reads('.lobby__hint', /left/);
  });

  const nameOf = (player: Player): string => (player === one ? 'Ana' : 'Ben');
  await check('+', 'Someone who is online is invited, and the match starts when they accept', async () => {
    const [host, guest] = one.room ? [two, one] : [one, two];
    host.room = null;
    await host.click('Quick match', '.menu');
    await guest.sees('.invite', 'the invitation');
    await guest.reads('.invite__title', `${nameOf(host)} wants to play 1 vs 1`);
    await host.reads('.dialog[open] [role="status"]', 'Asking 1 online player to join.');
    const size = guest.page.viewportSize()!;
    for (const [name, width, height] of [['invite-upright', 390, 760], ['invite-sideways', 760, 390], ['invite', size.width, size.height]] as const) {
      await guest.page.setViewportSize({ width, height });
      const { x, y, width: wide, height: high } = (await guest.page.locator('.invite').boundingBox())!;
      assert(x >= 0 && x + wide <= width && y >= 0 && y + high <= height, `The invitation is cut off at ${width} × ${height}`);
      await guest.shot(name);
    }
    const from = performance.now();
    await guest.click('Accept', '.invite');
    for (const player of [host, guest]) {
      await player.until('the match to begin', () => player.room?.phase === 'playing', 8000);
      await player.sees('.hud', 'the match');
      assert(!(await player.page.locator('.invite').isVisible()), 'The invitation is still there');
    }
    assert(host.room!.code === guest.room!.code && host.match!.players.every(({ isBot }) => !isBot), 'They do not play each other');
    return `${((performance.now() - from) / 1000).toFixed(1)} s after "Accept", countdown included`;
  });

  await check('+', 'An invitation can be turned down, and goes away after 10 seconds', async () => {
    await one.page.keyboard.press('Escape');
    await one.click('Leave match', '.dialog[open]');
    await one.click('Yes, leave', '.dialog[open]');
    await one.sees('.menu', 'the menu');
    await two.click('Main menu', '.results');
    await two.sees('.menu', 'the menu');
    one.room = two.room = null;
    // Also while a window is open.
    await one.click('How to play', '.menu');
    await two.click('Quick match', '.menu');
    await one.sees('.dialog[open] .invite', 'the invitation');
    await one.reads('.invite__title', 'Ben wants to play 1 vs 1');
    await one.shot('invite-window');
    await one.click('Not now', '.invite');
    await two.reads('.dialog[open] [role="status"]', /^Nobody else is searching yet\./);
    await two.click('Cancel', '.dialog[open]');
    await one.page.keyboard.press('Escape');

    await pause(3000);
    await one.click('Quick match', '.menu');
    await two.sees('.invite', 'the invitation', 1500);
    const from = performance.now();
    await two.page.locator('.invite').waitFor({ state: 'hidden', timeout: 12_000 });
    const seconds = (performance.now() - from) / 1000;
    assert(seconds > 8.5 && seconds < 10.8, `It was there for ${seconds.toFixed(1)} s`);
    noProblems([one, two]);
    return `after ${seconds.toFixed(1)} s`;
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
    for (const name of ['Play online', 'Leaderboard', 'How to play', 'Settings', 'Accounts']) {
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
    await one.sees('.dialog[open] .choices', 'the question');
    await fits(one, 'Question');
    await one.page.locator('.dialog[open]').getByRole('button', { name: 'Choose Lion' }).tap();
    await one.sees('.menu', 'the menu');
    assert(await one.page.locator('.menu .me__face').isDisabled(), 'The character can be changed');
    await one.page.locator('.corner').tap();
    await one.sees('.sound', 'the volume controls');
    await fits(one, 'Sound');
    await one.page.locator('.corner').tap();
    await intoMatchByTouch();
  });

  async function intoMatchByTouch(): Promise<void> {
    const tap = (player: Player, inside: string, name: string) => player.page.locator(inside).getByRole('button', { name, exact: true }).tap();
    await tap(one, '.menu', 'Create room');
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
    const front = one.onPage(camera, { col: 0, row: one.match!.map.rows - 0.5 });
    assert(front.y < deck.y, 'The controls cover the arena');
    const me = one.onPage(camera, one.tile());
    assert(me.x > 20 && me.x < 370, 'The own player is outside the picture');
    await one.shot('mobile-upright');
  });

  await check('20', 'Playing by touch', async () => {
    const [{ col, row }] = [one.tile()];
    const [up, down] = [1, 2] as const;
    // Not on the stick, but above the strip that belongs to it.
    const deck = (await one.page.locator('.touch').boundingBox())!;
    await one.thumb(up, { x: 90, y: deck.y - 60 });
    await one.until('its player to walk up', () => one.tile().row <= row - 2, 3000);
    await one.thumb(down);
    await one.until('its player to turn around', () => one.tile().row === row - 1, 1500);
    await one.thumb(up);
    await one.until('its player to walk up again', () => one.tile().row <= row - 2, 1500);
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
    const { cols, rows } = one.match!.map;
    const row = rows - 1;
    const [left, right] = [one.onPage(camera, { col: -0.5, row }), one.onPage(camera, { col: cols - 0.5, row })];
    assert(left.x >= stick.x + stick.width - 1 && right.x <= bomb.x + 1, 'The controls cover the arena');
    // The stick comes to a thumb that lands on the arena.
    const at = { x: 270, y: 210 };
    await one.thumb(1, at);
    await one.sees('.stick--held', 'the stick under the thumb');
    const held = (await one.page.locator('.stick').boundingBox())!;
    assert(Math.hypot(held.x + held.width / 2 - at.x, held.y + held.height / 2 - at.y) < 3, 'The stick is not where the thumb is');
    await one.thumb('lift');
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

/* --------------------------------------------------------- bots, and squads */

/** When the server of these tests brings bots to someone who is all alone, offers them, and fills up with them. The real defaults are 10, 15 and 30. */
const [ALONE_SECONDS, OFFER_SECONDS, FILL_SECONDS] = [3, 4, 11];

/** Gives these players a server of their own, where nobody else is searching. */
async function moveAway(env: Environment, players: Player[]): Promise<void> {
  if (env.remote) return;
  const port = await env.startServer({ BOT_ALONE_SECONDS: String(ALONE_SECONDS), BOT_OFFER_SECONDS: String(OFFER_SECONDS), BOT_FILL_SECONDS: String(FILL_SECONDS) });
  await Promise.all(
    players.map(async (player) => {
      const { playerId } = player;
      player.cable!.moveTo(port);
      await player.until('the other server', () => player.playerId !== playerId, 12_000);
      await player.sees('.menu__status[data-state="online"]', 'the connected menu', 10_000);
    }),
  );
}

async function searchFor(player: Player, mode: '1 vs 1' | '1 vs 3'): Promise<void> {
  await player.page.locator('.menu .segments--mode').getByText(mode, { exact: true }).click();
  await player.click('Quick match', '.menu');
  await player.sees('.dialog[open] .search__time', 'the search');
}

/** Waits until bots are offered, and returns after how many seconds that was. */
async function waitForOffer(player: Player, question: string): Promise<number> {
  const from = performance.now();
  assert(!(await player.page.locator('.offer').isVisible()), 'Bots are offered at once');
  await player.sees('.offer', 'the offer to play with bots', 35_000);
  await player.reads('.offer__title', question);
  assert(!player.room, 'Bots have joined without being asked');
  return (performance.now() - from) / 1000;
}

/** What the leaderboard says about a bot: its character, like for everyone else. */
const characterOf = (player: Player, bot: string): string => {
  const { character } = player.match!.players.find(({ name }) => name === bot)!;
  return character[0]!.toUpperCase() + character.slice(1);
};
const botsIn = (player: Player): string[] => player.match!.players.filter(({ isBot }) => isBot).map(({ name }) => name);
const begins = (player: Player): Promise<void> => player.until('the match to begin', () => player.room?.phase === 'playing', 14_000);

/** Stands on own bombs until this player is out, or the match is over. */
async function loseAll(player: Player): Promise<void> {
  const end = Date.now() + 40_000;
  while (player.stats.alive && !player.result) {
    assert(Date.now() < end, `${player.label} cannot lose`);
    await player.pressBomb();
    await pause(100);
  }
}

/** The lines of these players on the list for everyone, without their scores. */
async function linesOf(player: Player, names: string[], mode: '2 players' | '4 players', inside: string): Promise<string[]> {
  const lines = (await player.board('Everyone', inside, mode)).filter((line) => names.some((name) => line.startsWith(`${name} |`)));
  return lines.map((line) => line.split(' | ').slice(0, 2).join(' | ')).sort();
}

export const bots: Scenario = async (env, check, players) => {
  const player = await env.player('Lonely');
  players.push(player);
  const { page } = player;
  const field = page.locator('.menu .field__input');

  await check('+', 'The game suggests a name, and another one on request', async () => {
    const names = new Set([await field.inputValue()]);
    for (let i = 0; i < 3; i++) {
      await page.locator('.menu').getByRole('button', { name: 'Suggest a name' }).click();
      names.add(await field.inputValue());
    }
    for (const name of names) assert(/^[a-z]+\d{4}$/.test(name), `It suggests "${name}"`);
    assert(names.size === 4, `It suggests only ${names.size} names`);
    await player.shot('suggested-name');
    return `"${[...names].join('", "')}"`;
  });

  await check('+', 'A name is asked about once, and stays for good', async () => {
    const before = await field.inputValue();
    /** The browser tells the page a moment after the click that the question is gone. */
    const settles = (name: string): Promise<boolean> =>
      page.waitForFunction((name) => document.querySelector<HTMLInputElement>('.menu .field__input')?.value === name, name, { timeout: 2000 }).then(() => true, () => false);
    await field.fill('Celi');
    await field.blur();
    await page.getByRole('button', { name: 'Not yet' }).click();
    assert(await settles(before), 'The name is taken although the answer was "Not yet"');
    await field.fill('Celia');
    await field.blur();
    await page.getByRole('button', { name: 'I am Celia' }).click();
    assert((await settles('Celia')) && !(await field.isEditable()), 'The name can still be changed');
    assert(!(await page.locator('.menu').getByRole('button', { name: 'Suggest a name' }).isVisible()), 'The game still suggests names');
  });

  // As long as someone else has the game open, there is a reason to wait.
  const passerby = await env.player('Passerby');
  players.push(passerby);
  await moveAway(env, [player, passerby]);
  /** The first one that joins. */
  let known = '';

  await check('+', 'Whoever finds nobody is asked whether to play with a bot', async () => {
    await searchFor(player, '1 vs 1');
    await player.reads('.dialog[open] .dialog__title', 'Looking for an opponent');
    const seconds = await waitForOffer(player, 'Play with a bot?');
    await player.shot('bots-offer');
    return `after ${seconds.toFixed(0)} s here, and after 15 s by default`;
  });

  await check('+', 'With "No", the search goes on, until a bot joins by itself', async () => {
    await player.click('No, keep searching', '.dialog[open]');
    await page.locator('.offer').waitFor({ state: 'hidden' });
    await player.reads('.dialog[open] [role="status"]', /^(Nobody else is searching yet|Asking 1 online player to join)\. If nobody comes, a bot joins in \d+ seconds?\.$/);
    await pause(1000);
    assert(!player.room, 'The bot comes although nobody wants it yet');
    assert(!(await page.locator('.offer').isVisible()), 'The question comes again');
    await player.until('the bot', () => player.room, 40_000);
    await begins(player);
    const [name] = botsIn(player);
    assert(name && /^[A-Z][a-z]+\d{4}$/.test(name), `The bot is called "${name}"`);
    known = name;
    await player.reads('.panel--0 .panel__name', 'Celia');
    await player.reads('.panel--1 .panel__name', name);
    return `its name is ${name}`;
  });

  await check('+', 'The bot plays by itself', async () => {
    const home = player.tile(1);
    await player.until('the bot to walk', () => !same(player.tile(1), home), 15_000);
    await player.until('the bot to place a bomb', () => player.of('bomb-placed').some(({ bomb }) => bomb.owner === 1), 25_000);
    await player.shot('bots-match');
  });

  await check('+', 'Matches against bots count, and bots are on the leaderboard', async () => {
    await loseAll(player);
    await player.sees('.results', 'the result screen');
    const names = ['Celia', ...botsIn(player)];
    const expected = names.map((name, i) => `${name} | ${i === 0 ? 'You' : characterOf(player, name)}`).sort();
    const shown = await linesOf(player, names, '2 players', '.results');
    assert(equal(shown, expected), `The list says "${shown.join('", "')}" instead of "${expected.join('", "')}"`);
    assert((await linesOf(player, ['Celia'], '4 players', '.results')).length === 0, 'A duel counts on the list for squads');
    const here = await player.board('This browser', '.results');
    assert(here.length === 2 && here.some((line) => /^Celia \| You \|/.test(line)) && here.some((line) => line.startsWith(`${names[1]} | Met online |`)), `This browser remembers "${here.join('", "')}"`);
    return `"${shown.join('", "')}"`;
  });

  await check('+', 'A bot always wants a rematch', async () => {
    const { matchId } = player.match!;
    await player.click('Rematch', '.results');
    await player.until('a new match', () => player.match!.matchId !== matchId && player.room?.phase === 'playing', 12_000);
    await page.keyboard.press('Escape');
    await player.click('Leave match', '.dialog[open]');
    await player.click('Yes, leave', '.dialog[open]');
    await player.sees('.menu', 'the menu');
    const here = await player.board('This browser');
    assert(here.some((line) => /^Celia \| You \| [\d,]+ \| \d of 2$/.test(line)), `Walking out does not count: "${here.join('", "')}"`);
  });

  await check('+', 'With "Yes", the match begins at once, with the bot whose turn it is', async () => {
    player.room = null;
    await searchFor(player, '1 vs 1');
    await waitForOffer(player, 'Play with a bot?');
    const from = performance.now();
    await player.click('Yes', '.offer');
    await player.until('the bot', () => player.room, 2000);
    await begins(player);
    const seconds = (performance.now() - from) / 1000;
    // The bots take turns. On a server with many players, all others may have played more often.
    const [next] = botsIn(player);
    if (!env.remote) {
      assert(next !== known, `${known} joins again, although others have not played yet`);
      // Whatever happens to the server, it still knows whose turn it is.
      const matchesOf = (name: string): number => JSON.parse(env.database.hashes.get('bomberwaks:bots')?.get(name) ?? '{}').matches ?? 0;
      await player.until('both bots in the database', () => matchesOf(known) === 2 && matchesOf(next!) === 1, 25_000);
    }
    await player.click('Menu', '.hud').catch(() => page.keyboard.press('Escape'));
    await player.click('Leave match', '.dialog[open]');
    await player.click('Yes, leave', '.dialog[open]');
    await player.sees('.menu', 'the menu');
    return `${next} after ${known}, ${seconds.toFixed(1)} s later, countdown included`;
  });

  if (!env.remote) {
    await check('+', 'When nobody else is online, a bot joins sooner, without a question', async () => {
      await passerby.page.close();
      player.room = null;
      const from = performance.now();
      await searchFor(player, '1 vs 1');
      await player.reads('.dialog[open] [role="status"]', /^Nobody else is online right now, so a bot joins in \d+ seconds?\.$/);
      await player.shot('bots-alone');
      await player.until('the bot', () => player.room, ALONE_SECONDS * 1000 + 1500);
      const seconds = (performance.now() - from) / 1000;
      assert(seconds >= ALONE_SECONDS - 0.2, `The bot is there after ${seconds.toFixed(1)} s`);
      await begins(player);
      await page.keyboard.press('Escape');
      await player.click('Leave match', '.dialog[open]');
      await player.click('Yes, leave', '.dialog[open]');
      await player.sees('.menu', 'the menu');
      return `after ${seconds.toFixed(0)} s here, and after 10 s by default`;
    });
  }

  await check('+', 'Scores and names stay in the browser', async () => {
    const before = await player.board('This browser');
    await page.reload();
    await player.sees('.menu__status[data-state="online"]', 'the connected menu');
    assert(equal(await player.board('This browser'), before), 'The leaderboard is different after loading the page again');
    assert((await field.inputValue()) === 'Celia', 'The name is gone');
    // Next to each other, two windows are two players.
    const second = await page.context().newPage();
    await second.goto(env.pageUrl);
    await second.locator('.menu__status[data-state="online"]').waitFor();
    const name = await second.locator('.menu .field__input').inputValue();
    assert(/^[a-z]+\d{4}$/.test(name), `The second window plays as "${name}"`);
    await second.close();
    return `"${before.join('", "')}"`;
  });

  await check('+', 'Three people can have an account in one browser, and take turns', async () => {
    const accounts = async (): Promise<void> => {
      await page.locator('.menu').getByRole('button', { name: 'Accounts' }).click();
      await player.sees('.dialog[open] .account', 'the accounts');
    };
    for (const name of ['Dodong', 'Elsa']) {
      await accounts();
      await page.locator('.accounts__new .field__input').fill(name);
      await page.keyboard.press('Enter');
      await page.waitForFunction((wanted) => document.querySelector<HTMLInputElement>('.menu .field__input')!.value === wanted, name);
    }
    await accounts();
    assert(!(await page.locator('.accounts__new').isVisible()), 'There is room for a fourth account');
    await player.shot('accounts');
    assert((await page.locator('.account').count()) === 3, 'There are not three accounts');
    await page.locator('.account', { hasText: 'Celia' }).click();
    assert((await field.inputValue()) === 'Celia', 'Celia is not back');
    assert((await player.board('This browser')).some((line) => line.startsWith('Celia | You |')), "Celia's record is gone");
    noProblems([player]);
  });
};

export const squad: Scenario = async (env, check, players) => {
  const pair = await twoPages(env, players, { viewport: { width: 1366, height: 700 } });
  const [one, two] = pair;
  await enterNames(pair, ['Dora', 'Emil']);
  // Someone who might still join, so that these two are asked about bots.
  const passerby = await env.player('Passerby');
  players.push(passerby);
  await moveAway(env, [...pair, passerby]);

  await check('+', 'A private room for 1 vs 3 has four places', async () => {
    await one.page.locator('.menu .segments--mode').getByText('1 vs 3', { exact: true }).click();
    await one.click('Create room', '.menu');
    await two.click('Join room', '.menu');
    await two.page.locator('.code-input').fill(one.room!.code);
    await two.page.keyboard.press('Enter');
    for (const player of pair) {
      await player.sees('.lobby', 'the lobby');
      await player.until('both people', () => player.room!.members.filter(Boolean).length === 2, 2000);
      assert((await player.page.locator('.seat:visible').count()) === 4, 'There are not four places');
      await player.reads('.lobby__hint', 'Send the code to your friends. 2 more can join, and the match needs all four.');
    }
    await Promise.all(pair.map((player) => player.click('Ready', '.lobby').catch(() => undefined)));
    await pause(1000);
    assert(one.room!.phase === 'lobby', 'The match starts without a full squad');
    await one.shot('squad-private');
    for (const player of pair) {
      await player.click('Leave', '.lobby');
      await player.sees('.menu', 'the menu');
      player.room = null;
    }
  });

  await check('+', 'Two people who look for a 1 vs 3 match can play with two bots', async () => {
    await searchFor(one, '1 vs 3');
    await searchFor(two, '1 vs 3');
    for (const player of pair) await player.reads('.dialog[open] [role="status"]', /^2 of 4 players are here\./);
    await waitForOffer(one, 'Play with 2 bots?');
    await one.shot('squad-offer');
    await one.click('Yes', '.offer');
    for (const player of pair) {
      await player.sees('.lobby', 'the lobby');
      await player.until('the squad', () => player.room?.members.every(Boolean), 2000);
    }
    assert(one.room!.code === two.room!.code, 'They are not in the same room');
    const names = one.room!.members.map((member) => member!.name);
    assert(new Set(names).size === 4 && names.includes('Dora') && names.includes('Emil'), `The squad is "${names.join('", "')}"`);
    for (const slot of slotsOf(one.room!.members)) await one.reads(`.seat--${slot} .seat__name`, names[slot]!);
    await one.shot('squad-lobby');
    await Promise.all(pair.map((player) => player.click('Ready', '.lobby')));
    await Promise.all(pair.map(begins));
    return `"${names.join('", "')}"`;
  });

  await check('+', '1 vs 3 has a larger arena, and everyone sees all of it', async () => {
    const { cols, rows } = one.match!.map;
    assert(cols === 19 && rows === 15, `The arena has ${cols} by ${rows} tiles`);
    assert(equal(one.match!.map, two.match!.map), 'The players received different arenas');
    for (const player of pair) {
      assert((await player.page.locator('.panel:visible').count()) === 4, 'There are not four panels');
      await player.reads('.panel--left .panel__name', player === one ? 'Dora' : 'Emil');
      await seesWholeArena(player);
      await player.reads('.timer', /^3:5\d$/);
    }
    assert(slotsOf(one.match!.players).every((slot) => one.match!.stats[slot].lives === 3), 'Someone does not have all lives');
    await Promise.all(pair.map((player) => player.shot('squad-match')));
    return `${cols} by ${rows} tiles, four minutes`;
  });

  await check('+', 'Whoever is out watches the others', async () => {
    await loseAll(one);
    if (one.result) return 'the match was over before';
    await one.sees('.hud__watch', 'whom the page watches', 5000);
    await one.reads('.hud__watch', /^You are out\. Watching .+\.$/);
    const [, name] = /Watching (.+)\.$/.exec(await one.text('.hud__watch'))!;
    assert(name !== 'Dora' && one.match!.players.some((player) => player.name === name), `The page watches "${name}"`);
    await pause(600);
    await one.shot('squad-watching');
    assert(one.room!.phase === 'playing', 'The match ends with the first who is out');
    return name;
  });

  await check('+', 'When only bots are left, the match ends, and everyone has a place', async () => {
    await loseAll(two);
    for (const player of pair) {
      await player.until('the result', () => player.result, 5000);
      await player.sees('.results', 'the result screen');
      assert((await player.page.locator('.scores__name').count()) === 4, 'The result does not have four columns');
      const places = await player.page.locator('.scores tbody tr').first().locator('td').allTextContents();
      assert(places.length === 4 && equal(places, places.toSorted()) && places[0] === '1st', `The places are ${places.join(', ')}`);
    }
    assert(equal(one.result, two.result), 'The two browsers know different results');
    await pause(700);
    await one.shot('squad-result');
    return `"${await one.text('.results__title')} ${await one.text('.results__reason')}"`;
  });

  await check('+', '1 vs 3 has a leaderboard of its own', async () => {
    const everyone = one.result!.players.map(({ name }) => name);
    for (const player of pair) {
      const me = player === one ? 'Dora' : 'Emil';
      const shown = await linesOf(player, everyone, '4 players', '.results');
      assert(shown.length === 4 && shown.includes(`${me} | You`) && botsIn(one).every((name) => shown.includes(`${name} | ${characterOf(one, name)}`)), `${me} sees "${shown.join('", "')}"`);
      assert((await linesOf(player, ['Dora', 'Emil'], '2 players', '.results')).length === 0, 'A squad match counts on the list for duels');
    }
    await one.shot('squad-leaderboard');
  });

  await check('+', 'If someone leaves after the match, a bot takes the place', async () => {
    const { matchId } = one.match!;
    await two.click('Main menu', '.results');
    await two.sees('.menu', 'the menu');
    await one.reads('.notice', 'Emil left the room.');
    await one.click('Rematch', '.results');
    await one.until('a new match', () => one.match!.matchId !== matchId && one.room?.phase === 'playing', 12_000);
    assert(botsIn(one).length === 3, `There are ${botsIn(one).length} bots`);
    return 'and the rematch begins at once';
  });
  noProblems(pair);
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
    const staysInMenu = async (): Promise<void> => {
      for (const name of ['Play online', 'Quick match', 'Create room', 'Join room']) {
        assert(await page.locator('.menu').getByRole('button', { name, exact: true }).isDisabled(), `"${name}" is offered without a server`);
      }
    };
    await check('18', 'It also works in a sub-folder, as on GitHub Pages', async () => {
      const summary = await visit(at(FOLDER));
      await isConnected();
      return summary;
    });
    await check('+', 'The menu leads to X and Telegram, and the game stays open', async () => {
      // These addresses do not exist. The browser is given a page of its own for them.
      await page.context().route((url) => url.hostname.endsWith('.example'), (route) => route.fulfill({ contentType: 'text/html', body: '<title>Somewhere else</title>' }));
      for (const [name, address] of [['X', LINKS.x], ['Telegram', LINKS.telegram]] as const) {
        const [tab] = await Promise.all([page.waitForEvent('popup'), page.locator('.menu').getByRole('link', { name: `${name}, opens in a new tab`, exact: true }).click()]);
        await tab.waitForURL(address, { timeout: 5000 });
        assert(await tab.evaluate(() => window.opener === null), `The page on ${name} could control the game`);
        await tab.close();
      }
      assert(page.url() === at(FOLDER), 'The game has been left');
      await isConnected();
      await player.click('Create room', '.menu');
      await player.sees('.lobby', 'the lobby');
      assert(!(await page.locator('.menu__links').isVisible()), 'The links stay in the lobby');
      await player.click('Leave', '.lobby');
      await isConnected();
      assert(await page.locator('.menu__links').isVisible(), 'The links do not come back');
    });
    await check('+', 'Before there is a server, the page says so', async () => {
      await visit(at(ALONE));
      await player.reads('.menu__status', /no server address yet/);
      assert((await page.locator('.menu a').count()) === 0, 'There is a button without an address');
      await staysInMenu();
    });
    await check('+', 'A page that the server does not know says so', async () => {
      // The server only accepts "localhost". To a browser, this is another website.
      const address = new URL(env.pageUrl);
      address.hostname = '127.0.0.1';
      await visit(address.href);
      await player.reads('.menu__status', /does not accept players from this address/, 15_000);
      await staysInMenu();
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
