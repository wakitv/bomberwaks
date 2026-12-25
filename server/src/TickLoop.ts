import { TICK_MS } from '@bomberwaks/shared';

/** After a long hiccup, skip ahead instead of rushing through more ticks than this. */
const MAX_CATCH_UP = 6;

/** Calls back 30 times a second on average, making up for timers that fire late. */
export class TickLoop {
  private timer: NodeJS.Timeout | null = null;
  private due = 0;

  constructor(private readonly onTick: () => void) {}

  start(): void {
    this.due = performance.now() + TICK_MS;
    this.schedule();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    this.timer = setTimeout(() => this.run(), Math.max(0, this.due - performance.now()));
  }

  private run(): void {
    const now = performance.now();
    for (let i = 0; i < MAX_CATCH_UP && now >= this.due; i++) {
      this.onTick();
      this.due += TICK_MS;
    }
    if (now >= this.due) this.due = now + TICK_MS;
    this.schedule();
  }
}
