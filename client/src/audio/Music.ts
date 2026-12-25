import { pitch, type Synth } from './synth';

export type SongName = 'menu' | 'battle';

/** Seconds of music to prepare ahead of time, so a slow frame never causes a gap. */
const LOOKAHEAD = 0.18;
const STEPS_PER_BAR = 16;

interface Song {
  bpm: number;
  /** The menu is quiet, so its song needs more volume than one that plays among explosions. */
  level: number;
  /** One chord per bar: bass note, then the notes above it. */
  chords: string[][];
  /** One line per bar: a note, "-" to hold it, "." for silence. Sixteen steps. */
  lead: string[];
  /** Which sixteenths the bass plays, and how many octaves above its root. */
  bass: string;
  drums: { kick: string; clap: string; hat: string; tom: string };
}

/*
 * Two original pieces in the mood of a summer festival: hand drums, wooden
 * plucks and a pentatonic tune.
 */
const SONGS: Record<SongName, Song> = {
  menu: {
    bpm: 98,
    level: 1.4,
    chords: [
      ['D2', 'D4', 'F#4', 'A4', 'E5'],
      ['B1', 'D4', 'F#4', 'B4', 'E5'],
      ['G1', 'D4', 'G4', 'B4', 'D5'],
      ['A1', 'E4', 'A4', 'B4', 'E5'],
      ['D2', 'D4', 'F#4', 'A4', 'E5'],
      ['F#1', 'C#4', 'F#4', 'A4', 'E5'],
      ['G1', 'D4', 'G4', 'B4', 'F#5'],
      ['A1', 'D4', 'E4', 'A4', 'E5'],
    ],
    lead: [
      '. . . . A5 - . B5 - . A5 - F#5 - . .',
      'E5 - - . . . D5 - E5 - F#5 - - - . .',
      '. . . . B5 - . A5 - . F#5 - E5 - . .',
      'E5 - F#5 - A5 - - - - . . . . . . .',
      '. . . . A5 - . B5 - . D6 - B5 - . .',
      'A5 - - . . . F#5 - A5 - B5 - - - . .',
      '. . . . D6 - . B5 - . A5 - F#5 - E5 -',
      'D5 - - - - - . . . . . . . . . .',
    ],
    bass: '0.....0.0...1...',
    drums: { kick: 'x.....x.x.......', clap: '....x.......x...', hat: 'o.x.o.x.o.x.o.xo', tom: '..............x.' },
  },
  battle: {
    bpm: 142,
    level: 1,
    chords: [
      ['B1', 'B3', 'D4', 'F#4', 'A4'],
      ['B1', 'B3', 'D4', 'F#4', 'A4'],
      ['G1', 'B3', 'D4', 'G4', 'A4'],
      ['A1', 'C#4', 'E4', 'A4', 'B4'],
      ['B1', 'B3', 'D4', 'F#4', 'A4'],
      ['D2', 'A3', 'D4', 'F#4', 'B4'],
      ['E2', 'B3', 'E4', 'G4', 'B4'],
      ['F#1', 'C#4', 'E4', 'F#4', 'A#4'],
    ],
    lead: [
      'B4 . D5 . E5 . F#5 - . E5 D5 . E5 . B4 .',
      '. . A4 . B4 . D5 - . B4 A4 . B4 - . .',
      'B4 . D5 . E5 . F#5 - . A5 F#5 . E5 . D5 .',
      'E5 - - . F#5 . E5 . D5 . B4 . A4 - . .',
      'B5 . A5 . F#5 . E5 - . F#5 A5 . B5 . . .',
      'A5 . F#5 . E5 . D5 - . E5 F#5 . A5 - . .',
      'G5 . E5 . B4 . E5 - . G5 B5 . A5 . G5 .',
      'F#5 - - - . E5 . D5 . C#5 . A#4 - . . .',
    ],
    bass: '0.00..0.0.01.0..',
    drums: { kick: 'x...x...x...x.x.', clap: '....x.......x..x', hat: 'o.xxo.xxo.xxo.xx', tom: '..x...x...x...x.' },
  },
};

/** Plays a song in a loop by writing down its notes a moment before they sound. */
export class Music {
  private song: Song | null = null;
  private name: SongName | null = null;
  private step = 0;
  private nextAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly tunes = new Map<SongName, string[][]>();
  private readonly synth: Synth;
  private readonly volume: GainNode;
  /** 1 is normal. A little faster when time runs out. */
  speed = 1;

  constructor(synth: Synth) {
    this.volume = synth.ctx.createGain();
    this.volume.connect(synth.out);
    this.synth = synth.to(this.volume);
  }

  play(name: SongName | null): void {
    if (name === this.name) return;
    this.name = name;
    this.song = name ? SONGS[name] : null;
    this.speed = 1;
    this.step = 0;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!this.song || !name) return;
    this.volume.gain.setValueAtTime(this.song.level, this.synth.ctx.currentTime);
    if (!this.tunes.has(name)) this.tunes.set(name, SONGS[name].lead.map((bar) => bar.split(' ')));
    this.nextAt = this.synth.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.write(), 40);
  }

  private write(): void {
    const { song, synth } = this;
    if (!song) return;
    const now = synth.ctx.currentTime;
    // After a pause, continue from now instead of catching up.
    if (this.nextAt < now) this.nextAt = now + 0.02;
    while (this.nextAt < now + LOOKAHEAD) {
      this.writeStep(song, this.nextAt);
      this.nextAt += 15 / (song.bpm * this.speed);
      this.step++;
    }
  }

  private writeStep(song: Song, at: number): void {
    const { synth } = this;
    const bar = Math.floor(this.step / STEPS_PER_BAR);
    const i = this.step % STEPS_PER_BAR;
    const part = bar % song.chords.length;
    // The first time around, instruments join one after the other.
    const round = Math.floor(bar / song.chords.length);
    const sixteenth = 15 / (song.bpm * this.speed);
    const [root, ...chord] = song.chords[part]!;
    const battle = song === SONGS.battle;
    const swing = i % 2 === 1 ? sixteenth * (battle ? 0.08 : 0.18) : 0;
    const when = at + swing;

    const { kick, clap, hat, tom } = song.drums;
    const fill = part === song.chords.length - 1 && i >= 12;
    if (kick[i] === 'x') {
      synth.tone(when, { from: 145, to: 44, length: 0.2, gain: battle ? 0.62 : 0.42 });
      synth.noise(when, { filter: 'lowpass', from: 1800, length: 0.02, gain: 0.16 });
    }
    if (clap[i] === 'x' && !fill) {
      synth.noise(when, { filter: 'bandpass', from: 1500, q: 1.1, length: 0.13, gain: battle ? 0.3 : 0.17 });
      synth.noise(when + 0.012, { filter: 'bandpass', from: 1900, q: 1.4, length: 0.09, gain: battle ? 0.2 : 0.1 });
    }
    if (hat[i] === 'x') synth.noise(when, { filter: 'highpass', from: 8200, length: 0.03, gain: 0.07 });
    if (hat[i] === 'o') synth.noise(when, { filter: 'highpass', from: 7200, length: 0.07, gain: 0.06 });
    if (tom[i] === 'x' || fill) {
      const from = fill ? 240 - (i - 12) * 34 : 170 + (i % 5) * 16;
      synth.tone(when, { type: 'triangle', from, to: from * 0.55, length: 0.17, gain: fill ? 0.34 : 0.13 });
    }

    const bass = song.bass[i]!;
    if (bass !== '.') {
      const note = pitch(root!) * 2 ** Number(bass);
      synth.tone(when, { type: 'sawtooth', from: note, length: sixteenth * 2.2, gain: battle ? 0.26 : 0.2, cutoff: battle ? 900 : 520, cutoffTo: 160 });
      synth.tone(when, { from: note, length: sixteenth * 2.6, gain: 0.34 });
    }

    // Broken chords on a wooden pluck.
    const order = battle ? [0, 2, 1, 3, 2, 0, 3, 1] : [0, 1, 2, 3, 2, 1, 3, 2];
    if (battle ? i % 2 === 0 : i % 2 === 0 && i !== 14) this.pluck(when, pitch(chord[order[(i / 2) % 8]! % chord.length]!), battle ? 0.1 : 0.13);

    const tune = this.tunes.get(this.name!)![part]!;
    const note = tune[i]!;
    if (round === 0 && !battle) return;
    if (note !== '.' && note !== '-') {
      let length = 1;
      while (tune[i + length] === '-') length++;
      this.lead(when, pitch(note), length * sixteenth, battle ? 0.17 : 0.13);
      if (round % 2 === 1 && battle) this.lead(when, pitch(note) * 2, length * sixteenth * 0.6, 0.05);
    }
  }

  private pluck(at: number, frequency: number, gain: number): void {
    this.synth.tone(at, { from: frequency, length: 0.34, gain });
    this.synth.tone(at, { from: frequency * 3.98, length: 0.07, gain: gain * 0.45 });
  }

  private lead(at: number, frequency: number, length: number, gain: number): void {
    const hold = Math.max(0.16, length * 1.15);
    this.synth.tone(at, { type: 'square', from: frequency, length: hold, gain: gain * 0.6, attack: 0.01, cutoff: 3200, cutoffTo: 900 });
    this.synth.tone(at, { type: 'triangle', from: frequency, length: hold, gain, attack: 0.008, detune: 6 });
  }
}
