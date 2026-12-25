import type { Quality } from './Stage';

const LOWER: Record<Quality, Quality | null> = { high: 'medium', medium: 'low', low: null };
const WINDOW_SECONDS = 2.5;
const GOOD_FPS = 50;

/**
 * Lowers the graphics when frames take too long, but only if that helps. Some
 * laptops limit every page to 30 frames a second on battery. Lower graphics
 * change nothing there, so the better ones come back.
 */
export class AutoQuality {
  private seconds = 0;
  private frames = 0;
  private trial: { from: Quality; fps: number } | null = null;
  private settled = false;

  constructor(
    public level: Quality,
    private readonly apply: (quality: Quality) => void,
  ) {}

  /** Measure again from the start, for example after the window changed size. */
  restart(level: Quality): void {
    this.level = level;
    this.settled = false;
    this.trial = null;
    this.seconds = this.frames = 0;
  }

  frame(seconds: number): void {
    // Gaps this long come from switching tabs, not from drawing.
    if (this.settled || seconds > 0.25) return;
    this.seconds += seconds;
    this.frames++;
    if (this.seconds < WINDOW_SECONDS) return;
    const fps = this.frames / this.seconds;
    this.seconds = this.frames = 0;

    if (this.trial && fps < this.trial.fps * 1.12) {
      this.change(this.trial.from);
      this.settled = true;
      return;
    }
    this.trial = null;
    const lower = LOWER[this.level];
    if (fps >= GOOD_FPS || !lower) return;
    this.trial = { from: this.level, fps };
    this.change(lower);
  }

  private change(level: Quality): void {
    this.level = level;
    this.apply(level);
  }
}
