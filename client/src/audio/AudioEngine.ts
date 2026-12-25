import type { Settings } from '../settings';
import { EFFECTS } from './effects';
import { Music, type SongName } from './Music';
import type { SoundName } from './sounds';
import { Synth } from './synth';

/** The same sound twice within this time would only be louder, in seconds. */
const REPEAT_GAP = 0.035;

/** Turns a slider position into a volume. Squared, because loudness is not perceived linearly. */
const effectsVolume = ({ effects }: Settings): number => effects ** 2 * 0.9;
const musicVolume = ({ music }: Settings): number => music ** 2 * 1.35;

/** Plays all sound. Browsers only allow it after the first click or key press. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private music!: GainNode;
  private synth!: Synth;
  private player: Music | null = null;
  private song: SongName | null = null;
  private speed = 1;
  private settings: Settings | null = null;
  private readonly lastPlayed = new Map<SoundName, number>();

  constructor() {
    const unlock = (): void => this.unlock();
    for (const type of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(type, unlock, { capture: true, passive: true });
    // Timers slow down in hidden tabs, which would make the music stumble.
    document.addEventListener('visibilitychange', () => this.startSong());
  }

  applySettings(settings: Settings): void {
    this.settings = settings;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(settings.muted ? 0 : 1, now, 0.02);
    this.effects.gain.setTargetAtTime(effectsVolume(settings), now, 0.02);
    this.music.gain.setTargetAtTime(musicVolume(settings), now, 0.05);
  }

  play(name: SoundName, { pan = 0, volume = 1 }: { pan?: number; volume?: number } = {}): void {
    const { ctx } = this;
    if (!ctx || ctx.state !== 'running' || this.settings?.muted || this.settings?.effects === 0) return;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -1) < REPEAT_GAP) return;
    this.lastPlayed.set(name, now);

    const level = ctx.createGain();
    level.gain.value = volume;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    level.connect(panner).connect(this.effects);
    EFFECTS[name](this.synth.to(level), now + 0.002);
    // Every sound is over by then. Without this, the nodes would pile up.
    setTimeout(() => panner.disconnect(), 3500);

    if (name === 'explosion' || name === 'starburst') this.duck(now);
  }

  setSong(song: SongName | null): void {
    if (song === this.song) return;
    this.song = song;
    this.speed = 1;
    this.startSong();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    if (this.player) this.player.speed = speed;
  }

  private startSong(): void {
    if (!this.player) return;
    this.player.play(document.hidden ? null : this.song);
    this.player.speed = this.speed;
  }

  /** Makes room for a big sound by turning the music down for a moment. */
  private duck(now: number): void {
    if (!this.settings) return;
    const { gain } = this.music;
    const normal = musicVolume(this.settings);
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(normal * 0.45, now, 0.015);
    gain.setTargetAtTime(normal, now + 0.16, 0.16);
  }

  private unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const { ctx } = this;
      // Catches the peaks when many bombs go off together.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.ratio.value = 9;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.18;
      const headroom = ctx.createGain();
      headroom.gain.value = 0.85;
      this.master = ctx.createGain();
      this.effects = ctx.createGain();
      this.music = ctx.createGain();
      this.effects.connect(this.master);
      this.music.connect(this.master);
      this.master.connect(limiter).connect(headroom).connect(ctx.destination);
      this.synth = new Synth(ctx, this.effects);
      this.player = new Music(this.synth.to(this.music));
      if (this.settings) this.applySettings(this.settings);
      this.startSong();
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }
}
