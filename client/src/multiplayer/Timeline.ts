import { TICK_MS } from '@bomberwaks/shared';

const WINDOW_MS = 2000;

/**
 * Works out which server tick is "now" from the times at which snapshots arrive.
 * The quickest ones show the true rhythm. The rest were held up on the way, and
 * how much they vary decides how far behind the opponent has to be shown.
 */
export class Timeline {
  /** Ticks to stay behind, so that a late snapshot does not make movement stutter. */
  delay = 2.5;
  private samples: { at: number; offset: number }[] = [];
  private offset = 0;

  /** False until the first snapshot after a break. */
  get isKnown(): boolean {
    return this.samples.length > 0;
  }

  /** Forget everything. Call when the match stops or goes on after a pause. */
  reset(): void {
    this.samples = [];
  }

  add(tick: number, now: number): void {
    const offset = now - tick * TICK_MS;
    const first = this.samples.length === 0;
    this.samples.push({ at: now, offset });
    while (this.samples[0]!.at < now - WINDOW_MS) this.samples.shift();
    const sorted = this.samples.map((sample) => sample.offset).sort((a, b) => a - b);
    const quickest = sorted[0]!;
    const slowest = sorted[Math.floor((sorted.length - 1) * 0.95)]!;
    // Small steps, so the adjustment is never visible.
    this.offset = first ? quickest : this.offset + (quickest - this.offset) * 0.08;
    const wanted = Math.min(8, Math.max(1.8, 1.3 + (slowest - quickest) / TICK_MS));
    this.delay += (wanted - this.delay) * (wanted > this.delay ? 0.2 : 0.02);
  }

  /** The tick that a perfectly quick snapshot would be bringing right now. */
  tickAt(now: number): number {
    return (now - this.offset) / TICK_MS;
  }
}
