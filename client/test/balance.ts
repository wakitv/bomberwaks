/**
 * Lets bots play each character against every other one, and shows how often each
 * of them wins. That is how the cooldowns in rules.ts were chosen.
 *
 *   npm run balance                 4 matches per pair and level, about two minutes
 *   npm run balance -- 40 hard      40 matches per pair, only with hard bots
 *   npm run balance -- 40 from=40   40 more of them, with other random numbers
 *
 * Bots are not people. This shows whether an ability is far too strong or too
 * weak, and not whether it is fun.
 */
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CHARACTERS, type CharacterId, type PlayerSlot } from '@bomberwaks/shared';
import type { Level } from '../src/solo/skills';
import { play } from './bot-matches';

interface Job {
  pair: [CharacterId, CharacterId];
  level: Level;
  seed: number;
}

if (!isMainThread) {
  for (const { pair, level, seed } of workerData as Job[]) {
    // Every other match with changed corners, and always in the same arenas for every pair.
    const swapped = seed % 2 === 1;
    const { winner, durationMs } = play([level, level], 1 + (seed >> 1), swapped ? [pair[1], pair[0]] : pair);
    const first: PlayerSlot = swapped ? 1 : 0;
    parentPort!.postMessage({
      pair,
      points: winner === null ? 0.5 : winner === first ? 1 : 0,
      level,
      durationMs,
    });
  }
} else {
  const args = process.argv.slice(2);
  const matches = Number(args.find((arg) => /^\d+$/.test(arg)) ?? 4);
  const from = Number(args.find((arg) => /^from=\d+$/.test(arg))?.slice(5) ?? 0);
  const levels = (['easy', 'normal', 'hard'] as const).filter((level) => args.includes(level));
  if (levels.length === 0) levels.push('normal', 'hard');

  const jobs: Job[] = [];
  for (const level of levels) {
    CHARACTERS.forEach((one, i) => {
      for (const two of CHARACTERS.slice(i + 1)) for (let seed = from; seed < from + matches; seed++) jobs.push({ pair: [one, two], level, seed });
    });
  }
  // Spread evenly, whatever takes longer.
  const count = Math.max(1, availableParallelism() - 2);
  const parts = Array.from({ length: count }, (_, i) => jobs.filter((_, j) => j % count === i));
  /** The share of all matches won, by opponent and by level. A draw counts half. */
  const won = Object.fromEntries(CHARACTERS.map((id) => [id, {} as Record<string, number>]));
  let [drawn, playedMs] = [0, 0];
  await Promise.all(
    parts.map(
      (workerData) =>
        new Promise<void>((done, fail) => {
          const worker = new Worker(fileURLToPath(import.meta.url), { workerData, execArgv: process.execArgv });
          worker.on('message', ({ pair: [one, two], level, points, durationMs }: Pick<Job, 'pair' | 'level'> & { points: number; durationMs: number }) => {
            for (const [id, other, share] of [[one, two, points], [two, one, 1 - points]] as const) {
              const entry = won[id]!;
              entry[other] = (entry[other] ?? 0) + share / (matches * levels.length);
              entry[level] = (entry[level] ?? 0) + share / (matches * (CHARACTERS.length - 1));
            }
            if (points === 0.5) drawn++;
            playedMs += durationMs;
          });
          worker.on('error', fail);
          worker.on('exit', () => done());
        }),
    ),
  );

  const percent = (share: number): string => `${Math.round(share * 100)}%`.padStart(5);
  const overall = (id: CharacterId): number => levels.reduce((sum, level) => sum + won[id]![level]!, 0) / levels.length;
  console.log(`${jobs.length} matches between equally good bots (${levels.join(' and ')}), ${percent(drawn / jobs.length).trim()} drawn, ${Math.round(playedMs / jobs.length / 1000)} seconds on average\n`);
  console.log(`${''.padEnd(9)}  won ${levels.map((level) => level.padStart(7)).join('')}   against ${CHARACTERS.map((id) => id.slice(0, 4).padStart(5)).join('')}`);
  for (const id of [...CHARACTERS].sort((a, b) => overall(b) - overall(a))) {
    const byLevel = levels.map((level) => percent(won[id]![level]!).padStart(7)).join('');
    console.log(`${id.padEnd(9)}${percent(overall(id))} ${byLevel}           ${CHARACTERS.map((other) => (other === id ? '    -' : percent(won[id]![other]!))).join('')}`);
  }
  console.log(`\nWith this many matches, plus or minus ${Math.round((100 * 0.98) / Math.sqrt(matches * levels.length * (CHARACTERS.length - 1)))} points is chance.`);
}
