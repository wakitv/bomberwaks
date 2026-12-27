import { describe, expect, it } from 'vitest';
import { AutoQuality } from '../src/game/AutoQuality';
import type { Quality } from '../src/game/Stage';

/** A device that needs this long to draw a frame at each level, in seconds. */
class Device {
  readonly levels: Quality[] = [];
  readonly quality: AutoQuality;

  constructor(private readonly times: Record<Quality, number>, start: Quality = 'high') {
    this.quality = new AutoQuality(start, (level) => this.levels.push(level));
  }

  play(seconds: number): this {
    for (let time = 0; time < seconds; ) {
      const frame = this.times[this.quality.level];
      this.quality.frame(frame);
      time += frame;
    }
    return this;
  }

  pause(...gaps: number[]): this {
    for (const gap of gaps) this.quality.frame(gap);
    return this;
  }
}

describe('automatic graphics', () => {
  it('stay as they are on a fast device', () => {
    expect(new Device({ high: 1 / 60, medium: 1 / 60, low: 1 / 60 }).play(30).levels).toEqual([]);
  });

  it('go down one level at a time until the game is smooth', () => {
    expect(new Device({ high: 1 / 25, medium: 1 / 40, low: 1 / 60 }).play(30).levels).toEqual(['medium', 'low']);
    expect(new Device({ high: 1 / 25, medium: 1 / 58, low: 1 / 60 }).play(30).levels).toEqual(['medium']);
  });

  it('come back when simpler ones do not help', () => {
    expect(new Device({ high: 1 / 30, medium: 1 / 30, low: 1 / 30 }).play(60).levels).toEqual(['medium', 'high']);
  });

  it('stay low on a slow phone, even if that did not seem to help at first', () => {
    expect(new Device({ high: 1 / 10, medium: 1 / 16, low: 1 / 17 }, 'medium').play(60).levels).toEqual(['low']);
  });

  it('also go down on a device that needs a very long time for each frame', () => {
    for (const time of [0.24, 0.26, 0.4, 0.9]) {
      const device = new Device({ high: time, medium: time / 2, low: time / 4 });
      expect(device.play(8).levels[0], `${time} s for each frame`).toBe('medium');
      expect(device.play(16).levels, `${time} s for each frame`).toEqual(['medium', 'low']);
    }
  });

  it('do not go down because of other tabs or loading', () => {
    const device = new Device({ high: 1 / 60, medium: 1 / 60, low: 1 / 60 });
    for (let i = 0; i < 20; i++) device.play(1).pause(600).play(1).pause(0.8, 0.5, 0.3, 0.4);
    expect(device.levels).toEqual([]);
  });
});
