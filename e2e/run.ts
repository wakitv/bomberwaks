/*
 * Plays the game in real browsers: each player has a browser process and a
 * network line of their own, and acts through key presses, clicks and touches.
 *
 *   npm run test:e2e                     everything
 *   npm run test:e2e -- match draw       only some scenarios
 *   E2E_URL=https://... npm run test:e2e against a deployed copy
 *   HEADED=1                             show the browsers
 *   E2E_BROWSER=msedge                   use another installed browser
 */
import { Environment, OUTPUT } from './Environment';
import type { Player } from './Player';
import * as scenarios from './scenarios';
import type { Scenario } from './scenarios';

const all = scenarios as unknown as Record<string, Scenario>;
const wanted = process.argv.slice(2);
const names = wanted.length > 0 ? wanted : Object.keys(all);
const unknown = names.filter((name) => !all[name]);
if (unknown.length > 0) {
  console.error(`Unknown scenario: ${unknown.join(', ')}. Choose from: ${Object.keys(all).join(', ')}`);
  process.exit(1);
}

const env = new Environment();
const lines: { id: string; title: string; ok: boolean }[] = [];

async function play(name: string): Promise<void> {
  const players: Player[] = [];
  let reported = false;
  const check: scenarios.Check = async (id, title, run) => {
    const from = performance.now();
    const note = (ok: boolean, detail: string): void => {
      lines.push({ id, title, ok });
      const seconds = ((performance.now() - from) / 1000).toFixed(1);
      console.log(`${ok ? '  ok  ' : ' FAIL '} ${id.padStart(2)}  ${title} (${seconds} s)${detail && `\n          ${detail}`}`);
    };
    try {
      note(true, (await run()) ?? '');
    } catch (error) {
      note(false, (error as Error).message);
      reported = true;
      throw error;
    }
  };
  try {
    await all[name]!(env, check, players);
  } catch (error) {
    if (!reported) {
      console.log(` FAIL      ${name}: ${(error as Error).stack}`);
      lines.push({ id: '', title: name, ok: false });
    }
    await Promise.all(players.map((player) => player.shot(`failed-${name}`).catch(() => undefined)));
  }
  await Promise.all(players.map((player) => player.page.context().browser()?.close()));
}

try {
  await env.start();
  console.log(`Playing at ${env.pageUrl}\n`);
  // Two at a time: every scenario draws the game in several browsers.
  const queue = [...names];
  const worker = async (): Promise<void> => {
    for (let name = queue.shift(); name; name = queue.shift()) await play(name);
  };
  await Promise.all([worker(), worker()]);
} finally {
  await env.stop();
}

const failed = lines.filter(({ ok }) => !ok).length;
console.log(`\n${lines.length - failed} checks passed, ${failed} failed. Pictures are in ${OUTPUT}`);
process.exit(failed > 0 ? 1 : 0);
