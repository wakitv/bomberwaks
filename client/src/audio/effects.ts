import type { SoundName } from './sounds';
import { pitch, type Synth } from './synth';

const between = (min: number, max: number): number => min + Math.random() * (max - min);

/** Sparks popping after a blast, like the end of a firework. */
function crackle(synth: Synth, at: number, count: number, spread: number, gain: number): void {
  for (let i = 0; i < count; i++) {
    const when = at + Math.random() ** 1.6 * spread;
    synth.noise(when, { filter: 'bandpass', from: between(2600, 7200), q: 2.5, length: between(0.012, 0.045), gain: gain * between(0.35, 1) });
  }
}

function boom(synth: Synth, at: number, size: number): void {
  synth.tone(at, { from: 150, to: 34, length: 0.55 * size, gain: 0.95 });
  synth.tone(at, { type: 'triangle', from: 260, to: 48, length: 0.22, gain: 0.5 });
  synth.noise(at, { filter: 'lowpass', from: 3600, to: 130, length: 0.62 * size, gain: 0.85 });
  synth.noise(at, { filter: 'highpass', from: 2400, length: 0.07, gain: 0.4 });
}

function melody(synth: Synth, at: number, notes: [note: string, start: number, length: number][], type: OscillatorType, gain: number, cutoff: number): void {
  for (const [note, start, length] of notes) {
    synth.tone(at + start, { type, from: pitch(note), length, gain, attack: 0.012, cutoff, cutoffTo: cutoff * 0.45 });
    synth.tone(at + start, { type, from: pitch(note), length, gain: gain * 0.6, attack: 0.012, cutoff, cutoffTo: cutoff * 0.45, detune: 9 });
  }
}

export const EFFECTS: Record<SoundName, (synth: Synth, at: number) => void> = {
  place(synth, at) {
    synth.tone(at, { from: 260, to: 82, length: 0.13, gain: 0.7 });
    synth.noise(at, { filter: 'bandpass', from: 1500, to: 700, q: 1.2, length: 0.05, gain: 0.35 });
    synth.noise(at + 0.03, { filter: 'highpass', from: 5200, length: 0.3, gain: 0.07, attack: 0.03 });
  },
  tick(synth, at) {
    synth.tone(at, { type: 'triangle', from: 1180, to: 940, length: 0.06, gain: 0.55 });
    synth.noise(at, { filter: 'bandpass', from: 3400, q: 4, length: 0.02, gain: 0.4 });
  },
  /** The own ability is ready again. */
  charged(synth, at) {
    synth.tone(at, { type: 'triangle', from: pitch('A5'), length: 0.1, gain: 0.2 });
    synth.tone(at + 0.08, { type: 'triangle', from: pitch('E6'), length: 0.3, gain: 0.22 });
  },
  sprint(synth, at) {
    synth.noise(at, { filter: 'bandpass', from: 450, to: 3400, q: 1.1, length: 0.42, gain: 0.7, attack: 0.09 });
    synth.tone(at, { type: 'triangle', from: 300, to: 900, length: 0.2, gain: 0.3 });
  },
  roar(synth, at) {
    // Many short, rough voices make one big one.
    for (let i = 0; i < 9; i++) {
      const fall = 165 - i * 9;
      synth.tone(at + i * 0.07, { type: 'sawtooth', from: fall * between(0.94, 1.06), to: fall * 0.7, length: 0.17, gain: 0.42, cutoff: 1500 - i * 90, cutoffTo: 420, attack: 0.012 });
    }
    synth.noise(at, { filter: 'bandpass', from: 700, to: 240, q: 0.7, length: 0.8, gain: 0.8, attack: 0.07 });
    synth.tone(at, { from: 95, to: 48, length: 0.75, gain: 0.6, attack: 0.05 });
  },
  /** The spark of a bomb is blown out. */
  fizzle(synth, at) {
    synth.noise(at, { filter: 'highpass', from: 2600, to: 6500, length: 0.45, gain: 0.26, attack: 0.02 });
    synth.tone(at + 0.03, { from: 420, to: 110, length: 0.12, gain: 0.4 });
  },
  beam(synth, at) {
    synth.tone(at, { from: 260, to: 2600, length: 0.17, gain: 0.32 });
    synth.tone(at + 0.13, { from: 2600, to: 520, length: 0.3, gain: 0.26 });
    synth.tone(at + 0.13, { type: 'triangle', from: 1300, to: 260, length: 0.3, gain: 0.16, detune: 14 });
    ['A6', 'E7', 'C#7', 'A7'].forEach((note, i) => synth.tone(at + 0.12 + i * 0.05, { from: pitch(note), length: 0.16, gain: 0.07 }));
  },
  /** In at one end, and out at the other. */
  tunnel(synth, at) {
    synth.noise(at, { filter: 'bandpass', from: 2400, to: 320, q: 1.8, length: 0.2, gain: 0.6, attack: 0.02 });
    synth.noise(at + 0.14, { filter: 'bandpass', from: 320, to: 2600, q: 1.8, length: 0.26, gain: 0.6, attack: 0.05 });
    synth.tone(at, { type: 'triangle', from: 520, to: 170, length: 0.18, gain: 0.3 });
    synth.tone(at + 0.15, { type: 'triangle', from: 200, to: 640, length: 0.2, gain: 0.3 });
  },
  splash(synth, at) {
    synth.noise(at, { filter: 'bandpass', from: 1500, to: 520, q: 0.9, length: 0.2, gain: 0.4, attack: 0.01 });
    synth.tone(at + 0.03, { from: 340, to: 760, length: 0.09, gain: 0.18 });
  },
  inhale(synth, at) {
    synth.noise(at, { filter: 'bandpass', from: 380, to: 2700, q: 1.6, length: 0.62, gain: 0.75, attack: 0.5 });
    synth.tone(at, { type: 'triangle', from: 90, to: 230, length: 0.62, gain: 0.35, attack: 0.45 });
  },
  breath(synth, at) {
    synth.noise(at, { filter: 'lowpass', from: 3300, to: 320, length: 0.75, gain: 0.95, attack: 0.03 });
    synth.tone(at, { type: 'sawtooth', from: 125, to: 52, length: 0.6, gain: 0.4, cutoff: 800, cutoffTo: 220 });
    crackle(synth, at + 0.12, 16, 0.6, 0.2);
  },
  dig(synth, at) {
    for (let i = 0; i < 9; i++) {
      synth.noise(at + i * 0.088, { filter: 'bandpass', from: i % 2 ? 1500 : 950, to: 600, q: 1.5, length: 0.065, gain: 0.6 });
      synth.tone(at + i * 0.088, { from: 135, to: 80, length: 0.05, gain: 0.28 });
    }
  },
  remote(synth, at) {
    synth.noise(at, { filter: 'bandpass', from: 2900, q: 3, length: 0.02, gain: 0.5 });
    [0.03, 0.13, 0.23].forEach((when, i) => synth.tone(at + when, { type: 'square', from: pitch(i === 2 ? 'B6' : 'E6'), length: i === 2 ? 0.16 : 0.06, gain: 0.13, cutoff: 5200 }));
  },
  charge(synth, at) {
    synth.noise(at, { filter: 'lowpass', from: 1100, to: 380, length: 0.16, gain: 0.9, attack: 0.03 });
    for (let i = 0; i < 6; i++) synth.tone(at + 0.06 + i * 0.066, { from: 150 - (i % 2) * 34, to: 44, length: 0.09, gain: 0.75 });
    synth.noise(at + 0.08, { filter: 'bandpass', from: 500, to: 1500, q: 0.8, length: 0.4, gain: 0.35, attack: 0.1 });
  },
  dodge(synth, at) {
    ['A5', 'C#6', 'E6', 'A6'].forEach((note, i) => synth.tone(at + i * 0.045, { type: 'triangle', from: pitch(note), length: 0.24, gain: 0.2 }));
    // Something like a meow.
    synth.tone(at + 0.1, { type: 'sawtooth', from: 560, to: 960, length: 0.16, gain: 0.16, attack: 0.05, cutoff: 1400, cutoffTo: 3000 });
    synth.tone(at + 0.24, { type: 'sawtooth', from: 960, to: 480, length: 0.26, gain: 0.14, attack: 0.02, cutoff: 3000, cutoffTo: 900 });
  },
  beat(synth, at) {
    // A scratch, and then two deep beats that take their time.
    synth.noise(at, { filter: 'bandpass', from: 500, to: 3200, q: 2.2, length: 0.09, gain: 0.8 });
    synth.noise(at + 0.09, { filter: 'bandpass', from: 3200, to: 420, q: 2.2, length: 0.13, gain: 0.8 });
    for (const when of [0.24, 0.72]) {
      synth.tone(at + when, { from: 155, to: 40, length: 0.34, gain: 0.95 });
      synth.tone(at + when, { type: 'sawtooth', from: pitch('D2'), to: pitch('A1'), length: 0.4, gain: 0.3, cutoff: 460, cutoffTo: 160 });
    }
  },
  toss(synth, at) {
    synth.tone(at, { type: 'sawtooth', from: 135, to: 235, length: 0.13, gain: 0.32, cutoff: 900 });
    synth.noise(at + 0.07, { filter: 'bandpass', from: 420, to: 2100, q: 1.2, length: 0.28, gain: 0.6, attack: 0.05 });
  },
  explosion(synth, at) {
    boom(synth, at, 1);
    crackle(synth, at + 0.1, 14, 0.55, 0.2);
  },
  starburst(synth, at) {
    boom(synth, at, 1.25);
    crackle(synth, at + 0.08, 30, 1, 0.24);
    ['E6', 'G#6', 'B6', 'D#7', 'E7', 'B7'].forEach((note, i) => synth.tone(at + 0.04 + i * 0.045, { from: pitch(note), length: 0.7 - i * 0.05, gain: 0.07 }));
  },
  crate(synth, at) {
    for (let i = 0; i < 5; i++) {
      const when = at + i * between(0.012, 0.035);
      synth.noise(when, { filter: 'bandpass', from: between(700, 1900), q: 3, length: between(0.04, 0.09), gain: 0.75 });
      synth.tone(when, { type: 'triangle', from: between(190, 420), to: 110, length: 0.06, gain: 0.4 });
    }
  },
  reveal(synth, at) {
    synth.tone(at, { type: 'triangle', from: 620, to: 1240, length: 0.15, gain: 0.42 });
    synth.tone(at + 0.09, { from: 1860, length: 0.24, gain: 0.18 });
  },
  powerUp(synth, at) {
    ['D5', 'F#5', 'A5', 'D6', 'F#6'].forEach((note, i) => {
      synth.tone(at + i * 0.052, { type: 'triangle', from: pitch(note), length: 0.2, gain: 0.32 });
      synth.tone(at + i * 0.052, { type: 'square', from: pitch(note), length: 0.08, gain: 0.07, cutoff: 3500 });
    });
  },
  hurt(synth, at) {
    synth.tone(at, { type: 'sawtooth', from: 520, to: 130, length: 0.3, gain: 0.4, cutoff: 2400, cutoffTo: 500 });
    synth.noise(at, { filter: 'bandpass', from: 1100, q: 1, length: 0.09, gain: 0.55 });
    synth.tone(at + 0.02, { from: 170, to: 60, length: 0.22, gain: 0.5 });
  },
  shieldBreak(synth, at) {
    for (const partial of [1900, 2730, 3510, 4870, 6240]) synth.tone(at + between(0, 0.03), { from: partial * between(0.98, 1.02), length: between(0.25, 0.6), gain: 0.09 });
    synth.noise(at, { filter: 'highpass', from: 4200, length: 0.22, gain: 0.3 });
    synth.tone(at, { type: 'triangle', from: 480, to: 240, length: 0.14, gain: 0.3 });
  },
  /** Plate by plate, and then it shines. */
  armor(synth, at) {
    [0, 0.09, 0.18].forEach((when, i) => {
      synth.noise(at + when, { filter: 'bandpass', from: 3200 + i * 500, q: 3, length: 0.05, gain: 0.4 });
      for (const partial of [820, 1370, 2210]) synth.tone(at + when, { type: 'triangle', from: partial * (1 + i * 0.12), length: 0.16, gain: 0.1 });
    });
    ['A5', 'D6', 'A6'].forEach((note, i) => synth.tone(at + 0.28 + i * 0.05, { type: 'triangle', from: pitch(note), length: 0.4, gain: 0.16 }));
  },
  eliminated(synth, at) {
    synth.tone(at, { type: 'triangle', from: 980, to: 110, length: 0.75, gain: 0.4 });
    synth.tone(at, { type: 'square', from: 490, to: 55, length: 0.75, gain: 0.1, cutoff: 1500 });
    synth.tone(at + 0.72, { from: 120, to: 45, length: 0.3, gain: 0.8 });
    synth.noise(at + 0.72, { filter: 'lowpass', from: 900, to: 160, length: 0.18, gain: 0.5 });
  },
  victory(synth, at) {
    melody(synth, at, [['D5', 0, 0.16], ['D5', 0.16, 0.14], ['D5', 0.3, 0.14], ['F#5', 0.45, 0.34], ['E5', 0.78, 0.18], ['F#5', 0.96, 0.18], ['A5', 1.14, 1.1]], 'sawtooth', 0.2, 4200);
    melody(synth, at, [['A4', 0.45, 0.34], ['D4', 0.45, 0.34], ['C5', 0.78, 0.34], ['G4', 0.78, 0.34], ['F#5', 1.14, 1.1], ['D5', 1.14, 1.1], ['D4', 1.14, 1.1]], 'sawtooth', 0.12, 2600);
    synth.tone(at + 1.14, { from: 74, to: 60, length: 0.5, gain: 0.7 });
    crackle(synth, at + 1.2, 22, 0.9, 0.12);
  },
  defeat(synth, at) {
    melody(synth, at, [['A4', 0, 0.36], ['G4', 0.36, 0.36], ['F4', 0.72, 0.4], ['E4', 1.12, 1.1]], 'triangle', 0.34, 2200);
    melody(synth, at, [['D3', 0, 0.7], ['Bb2', 0.72, 0.4], ['A2', 1.12, 1.1], ['C#4', 1.12, 1.1]], 'sawtooth', 0.12, 900);
  },
  draw(synth, at) {
    melody(synth, at, [['G4', 0, 0.3], ['C5', 0.3, 0.3], ['G4', 0.6, 0.3], ['D5', 0.9, 0.8]], 'triangle', 0.32, 2600);
    melody(synth, at, [['C3', 0, 0.6], ['G3', 0.9, 0.8]], 'sawtooth', 0.14, 900);
  },
  countdown(synth, at) {
    synth.tone(at, { type: 'triangle', from: pitch('A4'), length: 0.2, gain: 0.5 });
    synth.tone(at, { type: 'square', from: pitch('A4'), length: 0.09, gain: 0.12, cutoff: 2600 });
    synth.tone(at, { from: 130, to: 60, length: 0.16, gain: 0.5 });
  },
  go(synth, at) {
    for (const note of ['A4', 'D5', 'F#5', 'A5']) synth.tone(at, { type: 'triangle', from: pitch(note), length: 0.6, gain: 0.25 });
    synth.tone(at, { from: 180, to: 50, length: 0.35, gain: 0.75 });
    synth.noise(at, { filter: 'highpass', from: 6000, length: 0.5, gain: 0.16 });
  },
  warning(synth, at) {
    for (const i of [0, 1, 2]) {
      synth.tone(at + i * 0.22, { type: 'square', from: pitch('E5'), length: 0.12, gain: 0.3, cutoff: 2800 });
      synth.tone(at + i * 0.22 + 0.1, { type: 'square', from: pitch('B4'), length: 0.12, gain: 0.3, cutoff: 2800 });
    }
  },
  join(synth, at) {
    synth.tone(at, { type: 'triangle', from: pitch('D5'), length: 0.16, gain: 0.35 });
    synth.tone(at + 0.12, { type: 'triangle', from: pitch('A5'), length: 0.34, gain: 0.35 });
  },
  ready(synth, at) {
    synth.tone(at, { from: 210, to: 70, length: 0.12, gain: 0.7 });
    synth.noise(at, { filter: 'bandpass', from: 900, q: 1, length: 0.05, gain: 0.4 });
    synth.tone(at + 0.07, { type: 'triangle', from: pitch('F#5'), length: 0.18, gain: 0.22 });
  },
  click(synth, at) {
    synth.tone(at, { type: 'triangle', from: 520, to: 260, length: 0.05, gain: 0.42 });
    synth.noise(at, { filter: 'bandpass', from: 2400, q: 2, length: 0.02, gain: 0.24 });
  },
  error(synth, at) {
    synth.tone(at, { type: 'square', from: 196, length: 0.13, gain: 0.16, cutoff: 1400 });
    synth.tone(at + 0.14, { type: 'square', from: 147, length: 0.22, gain: 0.16, cutoff: 1400 });
  },
  firework(synth, at) {
    synth.tone(at, { from: 95, to: 36, length: 0.45, gain: 0.5 });
    synth.noise(at, { filter: 'lowpass', from: 1300, to: 160, length: 0.4, gain: 0.35 });
    crackle(synth, at + 0.12, 12, 0.7, 0.1);
  },
};
