/** What a player should know about their own line to the server. */
export type SignalState = 'good' | 'weak' | 'lost';

/** Without any news for this long, whatever we do would reach the server too late to count. */
const SILENCE_MS = 600;
/** A gap between two snapshots that everyone can see. There should be 30 of them a second. */
const STUTTER_MS = 150;
/** For how long the picture may stand still within the last few seconds, before it is worth a warning. */
const TOLERANCE_MS = 350;
const MEMORY_MS = 4000;
/** A way to the server and back that makes it hard to play. If it stays like that, saying so once is enough. */
const SLOW_MS = 300;
const SLOW_WARNING_MS = 5000;

/** Judges the line to the server while a match is running, from the times at which snapshots arrive. */
export class Signal {
  private heardAt = 0;
  private gaps: { at: number; ms: number }[] = [];
  private isSlow = false;
  private slowUntil = 0;

  /** Listens from now on. The silence before does not count. */
  start(now: number): void {
    this.heardAt = now;
  }

  /** Something has arrived. */
  heard(now: number): void {
    const ms = now - this.heardAt;
    if (ms > STUTTER_MS) this.gaps.push({ at: now, ms });
    this.heardAt = now;
  }

  isSilent(now: number): boolean {
    return now - this.heardAt > SILENCE_MS;
  }

  /** `ping` is the time to the server and back, if it is known. */
  state(now: number, ping: number | null): SignalState {
    if (this.isSilent(now)) return 'lost';
    const wasSlow = this.isSlow;
    // The way back is a little longer, so that it does not flicker.
    this.isSlow = ping !== null && ping > (wasSlow ? SLOW_MS * 0.8 : SLOW_MS);
    if (this.isSlow && !wasSlow) this.slowUntil = now + SLOW_WARNING_MS;
    this.gaps = this.gaps.filter(({ at }) => now - at < MEMORY_MS);
    const stoodStill = this.gaps.reduce((sum, { ms }) => sum + ms, 0);
    return stoodStill > TOLERANCE_MS || (this.isSlow && now < this.slowUntil) ? 'weak' : 'good';
  }
}
