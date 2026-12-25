import { devices } from 'playwright-core';
import { io } from 'socket.io-client';
import { PROTOCOL_VERSION, TICK_RATE, type PlayerSlot, type PowerUpKind } from '@bomberwaks/shared';
import { GRACE_SECONDS, type Environment } from './Environment';
import { Player, assert, expectedBlast, pause, same } from './Player';

/** Runs one numbered check. The numbers are those of the project brief. */
export type Check = (id: string, title: string, run: () => Promise<string | void>) => Promise<void>;
export type Scenario = (env: Environment, check: Check, players: Player[]) => Promise<void>;

const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const hearts = (player: Player, slot: PlayerSlot): Promise<number> => player.page.locator(`.panel--${slot} .panel__lives .icon:not(.icon--spent)`).count();

async function twoPlayers(env: Environment, players: Player[], options?: Parameters<Environment['player']>[1]): Promise<[Player, Player]> {
  const pair = await Promise.all([env.player('Player 1', options), env.player('Player 2', options)]);
  players.push(...pair);
  await Promise.all(
    pair.map(async (player, i) => {
      const field = player.page.locator('.menu .field__input');
      await field.fill(['Ana', 'Ben'][i]!);
      await field.blur();
    }),
  );
  return pair;
}

/** From the menu into a running match, through a private room. */
async function intoMatch([one, two]: [Player, Player]): Promise<void> {
  await one.click('Create private room', '.menu');
  await one.sees('.lobby', 'the lobby');
  await two.click('Join room', '.menu');
  await two.page.locator('.code-input').fill(one.room!.code);
  await two.page.keyboard.press('Enter');
  await two.sees('.lobby', 'the lobby');
  await two.click('Ready', '.lobby');
  await one.click('Ready', '.lobby');
  await one.click('Start match', '.lobby');
  await Promise.all([one, two].map((player) => player.until('the match to begin', () => player.room?.phase === 'playing', 12_000)));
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

  await check('4', 'Both players can ready up', async () => {
    const start = one.page.getByRole('button', { name: 'Start match' });
    assert(await start.isDisabled(), 'The host can start before anyone is ready');
    await two.click('Ready', '.lobby');
    for (const player of both) await player.sees('.seat--1 .stamp', "Player 2's ready stamp");
    assert(await start.isDisabled(), 'The host can start before both are ready');
    await one.click('Ready', '.lobby');
    for (const player of both) await player.sees('.seat--0 .stamp', "Player 1's ready stamp");
    assert(!(await two.page.getByRole('button', { name: 'Start match' }).isVisible()), 'Player 2 can start the match as well');
  });

  await check('5', 'The host can start the match', async () => {
    await one.click('Start match', '.lobby');
    const began = await Promise.all(both.map((player) => player.until('the match to begin', () => player.room?.phase === 'playing', 12_000).then(() => performance.now())));
    assert(one.match!.matchId === two.match!.matchId, 'The players are in different matches');
    assert(equal(one.match!.map, two.match!.map), 'The players received different arenas');
    const gap = Math.abs(began[0]! - began[1]!);
    assert(gap < 120, `One player starts ${gap.toFixed(0)} ms before the other`);
    for (const player of both) await player.sees('.hud', 'the match');
    return `both start within ${gap.toFixed(0)} ms, in the same arena`;
  });

  const cameraFor = async (player: Player, slot: PlayerSlot) => (await player.cameras())[slot]!;
  const start = await cameraFor(one, 0);
  await check('6', 'Both split-screen cameras work in both browsers', async () => {
    for (const player of both) {
      const views = await player.cameras();
      assert(views.length === 2, `${player.label} sees ${views.length} views instead of 2`);
      const [left, right] = views as [typeof start, typeof start];
      const { width, height } = await player.page.evaluate(() => {
        const canvas = document.querySelector('canvas')!;
        return { width: canvas.width, height: canvas.height };
      });
      assert(left.viewport[2] === right.viewport[2] && left.viewport[3] === height && right.viewport[3] === height, 'The views have different sizes');
      assert(left.viewport[0] === 0 && right.viewport[0] + right.viewport[2] === width && left.viewport[2] < right.viewport[0], 'The views are not side by side');
      for (const { aspect, viewport } of views) assert(Math.abs(aspect - viewport[2] / viewport[3]) < 0.02, 'A view is stretched');
      // Player 1 starts at the bottom left, Player 2 at the top right.
      assert(left.position.x < right.position.x && left.position.z > right.position.z, 'The cameras do not look at their own players');
    }
    await Promise.all(both.map((player) => player.shot('match-start')));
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
    assert(equal(one.match!.map.cells, two.match!.map.cells), 'The arenas differ afterwards');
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
    assert(equal(one.match!.powerUps, two.match!.powerUps), 'Different power-ups are left on the ground');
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

  await check('6', 'Each camera follows its own player', async () => {
    const shift = async (player: Player, slot: PlayerSlot) => {
      const { position } = await cameraFor(player, slot);
      return { x: position.x, z: position.z };
    };
    const right = await shift(one, 1);
    for (let round = 0; ; round++) {
      // To the reachable tile that is furthest from home.
      const far = (tile: { col: number; row: number }) => tile.col * 1.5 + (10 - tile.row);
      let goal = one.tile();
      one.pathTo((tile) => (far(tile) > far(goal) && (goal = tile), false));
      await one.walk(one.pathTo((tile) => same(tile, goal))!);
      await pause(900);
      const views = await Promise.all(both.map((player) => shift(player, 0)));
      const moved = Math.hypot(views[0]!.x - start.position.x, views[0]!.z - start.position.z);
      if (moved > 0.6) {
        assert(Math.hypot(views[0]!.x - views[1]!.x, views[0]!.z - views[1]!.z) < 0.25, 'The two browsers follow Player 1 differently');
        const still = await shift(one, 1);
        assert(Math.hypot(still.x - right.x, still.z - right.z) < 0.05, "Player 2's camera moved with Player 1");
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

  await check('+', 'Neither browser reported an error', async () => noProblems(both));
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
    const from = two.position().y;
    const goal = Math.round(from) === 0 ? 1 : 0;
    await two.walk([{ col: two.tile().col, row: goal }]);
    await one.until('Player 2 to move again', () => one.tile(1).row === goal, 1000);
  };

  if (cable) {
    await check('15', 'A lost signal pauses the match', async () => {
      cable.silence();
      const from = performance.now();
      await one.reads('.banner__title', 'Ben lost connection', 6000);
      const noticed = performance.now() - from;
      const { tick } = one.match!;
      await pause(500);
      assert(one.match!.tick === tick, 'The match goes on without Player 2');
      await one.shot('connection-paused');
      return `noticed after ${(noticed / 1000).toFixed(1)} s, and Player 1 is told`;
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
      await two.reads('.cover__box p', /Connection lost/);
      await one.reads('.banner__title', 'Ben lost connection');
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
    const largest = Math.max(...jumps.map(({ step }) => step));
    assert(largest < 0.3, `Player 1 jumps by ${largest.toFixed(2)} tiles`);
    const [here, there] = [one.position(0), path.at(-1)!];
    assert(Math.abs(here.y - 5 - there.z) < 0.02, 'Player 1 ends up in a different place on the other screen');
    return `largest step between two frames ${largest.toFixed(2)} tiles, top speed ${fastest.toFixed(1)} tiles/s (walking is 3.6)`;
  });
  noProblems([one, two]);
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
  const [one, two] = await twoPlayers(env, players, { viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent });

  /** Every control has to be fully on the page, or inside a part that scrolls. */
  const fits = async (player: Player, screen: string): Promise<void> => {
    const outside = await player.page.evaluate(() => {
      const scope = document.querySelector('dialog[open]') ?? document.body;
      const width = document.documentElement.clientWidth;
      const problems = document.documentElement.scrollWidth > width ? ['the page scrolls sideways'] : [];
      for (const element of scope.querySelectorAll<HTMLElement>('button, input, .panel, .timer, .seat, .ticket')) {
        if (!element.checkVisibility() || element.closest('.offscreen')) continue;
        const { left, right, top, bottom } = element.getBoundingClientRect();
        const scrolls = element.closest('.dialog__body, .menu__label, .results__card');
        if (left < -1 || right > width + 1 || (!scrolls && (top < -1 || bottom > innerHeight + 1))) problems.push(`${element.className || element.tagName} "${element.textContent}" is cut off`);
      }
      return problems;
    });
    assert(outside.length === 0, `${screen}: ${outside.join('; ')}`);
  };

  await check('20', 'Menu, windows and lobby fit on a phone', async () => {
    await fits(one, 'Menu');
    for (const name of ['Play online', 'How to play', 'Settings']) {
      await one.page.locator('.menu').getByRole('button', { name, exact: true }).tap();
      await one.sees('.dialog[open]', name);
      await pause(200);
      await fits(one, name);
      await one.page.locator('.dialog[open]').getByRole('button', { name: 'Close' }).tap();
    }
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
    await tap(one, '.lobby', 'Ready');
    await fits(one, 'Lobby with two players');
    await tap(one, '.lobby', 'Start match');
    await Promise.all([one, two].map((player) => player.until('the match to begin', () => player.room?.phase === 'playing', 12_000)));
  }

  await check('20', 'Upright: views one above the other, controls below', async () => {
    await fits(one, 'Match');
    const [top, bottom] = await one.cameras();
    assert(top && bottom, 'There are not two views');
    assert(top.viewport[0] === bottom.viewport[0] && top.viewport[1] > bottom.viewport[1] && Math.abs(top.viewport[3] - bottom.viewport[3]) <= 1, 'The views are not stacked');
    const ratio = await one.page.evaluate(() => document.querySelector('canvas')!.height / innerHeight);
    const deck = (await one.page.locator('.touch').boundingBox())!;
    assert(bottom.viewport[1] / ratio >= 760 - deck.y - 1, 'The controls cover a view');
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

  await check('20', 'Sideways: views side by side, controls at the edges', async () => {
    await one.page.setViewportSize({ width: 760, height: 360 });
    await pause(400);
    await fits(one, 'Match sideways');
    const [left, right] = await one.cameras();
    assert(left && right && left.viewport[1] === right.viewport[1] && left.viewport[0] < right.viewport[0], 'The views are not side by side');
    const bomb = (await one.page.locator('.touch__bomb').boundingBox())!;
    const ratio = await one.page.evaluate(() => document.querySelector('canvas')!.width / innerWidth);
    assert(bomb.x >= (right.viewport[0] + right.viewport[2]) / ratio, 'The bomb button covers a view');
    await one.shot('mobile-sideways');
  });

  await check('20', 'The result fits upright and sideways', async () => {
    await two.page.locator('.cluster__menu').tap();
    await two.sees('.dialog[open]', 'the menu');
    await two.page.getByRole('button', { name: 'Leave match' }).tap();
    await two.page.getByRole('button', { name: /Really leave/ }).tap();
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

/* ------------------------------------------------------------ hosting, sound */

export const hosting: Scenario = async (env, check, players) => {
  const requests: string[] = [];
  const player = await env.player('Visitor');
  players.push(player);
  player.page.on('request', (request) => requests.push(request.url()));
  await check('18', env.remote ? 'The page works at its public address' : 'The built page works from a sub-folder, as on GitHub Pages', async () => {
    await player.page.reload({ waitUntil: 'networkidle' });
    await player.sees('.menu__status[data-state="online"]', 'the connected menu', 60_000);
    const folder = new URL('.', env.pageUrl).href;
    const files = requests.filter((url) => url.startsWith('http') && !url.includes('/socket.io/'));
    const outside = files.filter((url) => !url.startsWith(folder));
    assert(outside.length === 0, `Files outside the project folder: ${outside.join(', ')}`);
    assert(await player.page.evaluate(() => document.fonts.check('20px "Dela Gothic One"')), 'The title font is missing');
    noProblems([player]);
    return `${files.length} files, none missing`;
  });

  if (!env.remote) {
    await check('19', 'The production server answers its health check and refuses other sites', async () => {
      const health = (await (await fetch(`${env.serverUrl}/health`)).json()) as { status: string };
      assert(health.status === 'ok', `The health check says ${JSON.stringify(health)}`);
      const accepted = async (origin: string): Promise<boolean> => {
        const socket = io(env.serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, extraHeaders: { origin }, auth: { protocol: PROTOCOL_VERSION, name: 'Test', token: null } });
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

  await check('+', 'Sound plays after the first click, and can be muted', async () => {
    assert((await player.loudness()) === 0, 'Sound plays before the first click');
    await player.click('Settings', '.menu');
    let music = 0;
    for (let i = 0; i < 20; i++) {
      await pause(100);
      music = Math.max(music, await player.loudness());
    }
    assert(music > 0.005, `The music is silent (${music.toFixed(4)})`);
    await player.page.getByRole('switch', { name: 'Mute everything' }).click();
    await pause(700);
    const muted = await player.loudness();
    assert(muted < 0.0005, `Muting leaves some sound (${muted.toFixed(5)})`);
    return `music level ${(20 * Math.log10(music)).toFixed(0)} dB`;
  });

  await check('+', 'Only the newest tab plays, and the older one can take over again', async () => {
    const [second] = await Promise.all([player.page.waitForEvent('popup'), player.page.evaluate(() => void window.open(location.href))]);
    await second.locator('.menu__status[data-state="online"]').waitFor({ timeout: 10_000 });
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
