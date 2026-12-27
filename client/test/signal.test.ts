import { describe, expect, it } from 'vitest';
import { TICK_MS } from '@bomberwaks/shared';
import { Signal, type SignalState } from '../src/multiplayer/Signal';

/** Lets snapshots arrive for a while, and collects what the player would be told in the meantime. */
class Line {
  now = 0;
  readonly signal = new Signal();

  constructor() {
    this.signal.start(0);
  }

  receive(ms: number, ping: number | null = 40, every = TICK_MS): SignalState[] {
    const states: SignalState[] = [];
    for (const end = this.now + ms; this.now < end; ) {
      this.now += every;
      this.signal.heard(this.now);
      states.push(this.signal.state(this.now, ping));
    }
    return states;
  }

  /** Nothing arrives. */
  wait(ms: number, ping: number | null = 40): SignalState {
    this.now += ms;
    return this.signal.state(this.now, ping);
  }
}

const only = (states: SignalState[]): SignalState[] => [...new Set(states)];

describe('the signal', () => {
  it('is good while snapshots arrive evenly, and nobody is warned because of one hiccup', () => {
    const line = new Line();
    expect(only(line.receive(5000))).toEqual(['good']);
    expect(line.wait(300)).toBe('good');
    expect(only(line.receive(5000))).toEqual(['good']);
  });

  it('is lost when nothing arrives, then weak, and good again after a while', () => {
    const line = new Line();
    line.receive(2000);
    expect(line.wait(550)).toBe('good');
    expect(line.wait(100)).toBe('lost');
    expect(line.wait(4000)).toBe('lost');
    expect(only(line.receive(3500))).toEqual(['weak']);
    line.receive(1000);
    expect(only(line.receive(2000))).toEqual(['good']);
  });

  it('is weak for as long as the picture keeps standing still', () => {
    const line = new Line();
    line.receive(1000);
    for (let i = 0; i < 3; i++) {
      line.wait(220);
      line.receive(400);
    }
    for (let i = 0; i < 10; i++) {
      line.wait(220);
      expect(only(line.receive(900))).toEqual(['weak']);
    }
    line.receive(4500);
    expect(only(line.receive(1000))).toEqual(['good']);
  });

  it('mentions a long but steady way once, not all the time', () => {
    const line = new Line();
    expect(only(line.receive(2000, 250))).toEqual(['good']);
    expect(only(line.receive(4500, 340))).toEqual(['weak']);
    line.receive(1000, 340);
    // It goes up and down a little.
    for (const ping of [330, 280, 310, 260, 320]) expect(only(line.receive(1000, ping))).toEqual(['good']);
    line.receive(3000, 100);
    expect(only(line.receive(1000, 340))).toEqual(['weak']);
  });

  it('is not judged by the time before it was listened to, nor by an unknown way', () => {
    const line = new Line();
    line.wait(20_000);
    line.signal.start(line.now);
    expect(line.wait(0, null)).toBe('good');
    expect(only(line.receive(1000, null))).toEqual(['good']);
  });
});
