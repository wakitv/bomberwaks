/** Building blocks for sounds. Everything in this game is synthesized, so there are no audio files. */
export class Synth {
  private readonly noiseBuffer: AudioBuffer;

  constructor(
    readonly ctx: AudioContext,
    readonly out: AudioNode,
  ) {
    const { sampleRate } = ctx;
    this.noiseBuffer = ctx.createBuffer(1, sampleRate * 2, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  /** The same instruments, playing somewhere else. */
  to(out: AudioNode): Synth {
    const copy = Object.create(this) as Synth & { out: AudioNode };
    copy.out = out;
    return copy;
  }

  /** A note that starts quickly and fades out, optionally sliding to another pitch. */
  tone(at: number, options: { type?: OscillatorType; from: number; to?: number; length: number; gain: number; attack?: number; cutoff?: number; cutoffTo?: number; detune?: number }): void {
    const { type = 'sine', from, to = from, length, gain, attack = 0.004, cutoff, cutoffTo = cutoff, detune = 0 } = options;
    const oscillator = this.ctx.createOscillator();
    oscillator.type = type;
    oscillator.detune.value = detune;
    oscillator.frequency.setValueAtTime(from, at);
    if (to !== from) oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
    const envelope = this.envelope(at, length, gain, attack);
    if (cutoff) oscillator.connect(this.filter(at, length, 'lowpass', cutoff, cutoffTo!, 1)).connect(envelope);
    else oscillator.connect(envelope);
    oscillator.start(at);
    oscillator.stop(at + length + 0.05);
  }

  /** Filtered noise: wind, wood, cymbals, fire. */
  noise(at: number, options: { filter: BiquadFilterType; from: number; to?: number; q?: number; length: number; gain: number; attack?: number }): void {
    const { filter, from, to = from, q = 0.8, length, gain, attack = 0.002 } = options;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    source.connect(this.filter(at, length, filter, from, to, q)).connect(this.envelope(at, length, gain, attack));
    source.start(at, Math.random() * 1.5);
    source.stop(at + length + 0.05);
  }

  private envelope(at: number, length: number, gain: number, attack: number): GainNode {
    const node = this.ctx.createGain();
    node.gain.setValueAtTime(0.0001, at);
    node.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(attack + 0.01, length));
    node.connect(this.out);
    return node;
  }

  private filter(at: number, length: number, type: BiquadFilterType, from: number, to: number, q: number): BiquadFilterNode {
    const node = this.ctx.createBiquadFilter();
    node.type = type;
    node.Q.value = q;
    node.frequency.setValueAtTime(from, at);
    if (to !== from) node.frequency.exponentialRampToValueAtTime(to, at + length);
    return node;
  }
}

/** Frequency of a note such as "A4" or "Bb3". */
export function pitch(note: string): number {
  const [, letter, accidental, octave] = /^([A-G])([#b]?)(\d)$/.exec(note)!;
  const semitone = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter as 'C']! + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);
  return 440 * 2 ** ((semitone - 9) / 12 + Number(octave) - 4);
}
