/**
 * Generative music in the modes of the region. Each mood owns a mode, a tempo, a drum pattern and a few rules for its
 * melody; the melody itself is improvised note by note and never repeats exactly. Moods cross-fade.
 */
export type Mood = "silence" | "peace" | "tension" | "battle" | "victory" | "defeat";

/** Scale steps in cents above the tonic. Rast and Bayati use the neutral intervals that give the modes their colour. */
export const MODES = {
  rast: [0, 200, 350, 500, 700, 900, 1050],
  bayati: [0, 150, 300, 500, 700, 800, 1000],
  hijaz: [0, 100, 400, 500, 700, 800, 1000],
  ajam: [0, 200, 400, 500, 700, 900, 1100],
  saba: [0, 150, 300, 400, 700, 800, 1000],
} as const;

interface Style {
  mode: keyof typeof MODES;
  /** Hz. */
  tonic: number;
  beatsPerMinute: number;
  /** One letter per eighth: D low stroke, t rim stroke, k soft rim stroke. */
  drums: string;
  drumLevel: number;
  /** Chance of a plucked note on each eighth. */
  density: number;
  /** Chance that a phrase is answered by the flute. */
  flute: number;
  drone: number;
  /** Plays once and then stops. */
  bars?: number;
}
export const STYLES: Record<Exclude<Mood, "silence">, Style> = {
  peace: { mode: "rast", tonic: 146.83, beatsPerMinute: 66, drums: "D...t...D.t.t...", drumLevel: 0.16, density: 0.42, flute: 0.55, drone: 0.5 },
  tension: { mode: "hijaz", tonic: 130.81, beatsPerMinute: 76, drums: "D.....k.D...k...", drumLevel: 0.34, density: 0.24, flute: 0.25, drone: 1 },
  battle: { mode: "hijaz", tonic: 146.83, beatsPerMinute: 128, drums: "Dkt.tkD.tkt.Dktk", drumLevel: 0.62, density: 0.62, flute: 0.15, drone: 0.9 },
  victory: { mode: "ajam", tonic: 146.83, beatsPerMinute: 104, drums: "D.t.D.t.DDt.DktD", drumLevel: 0.5, density: 0.8, flute: 0.8, drone: 0.6, bars: 6 },
  defeat: { mode: "saba", tonic: 110, beatsPerMinute: 54, drums: "D.......D.......", drumLevel: 0.3, density: 0.3, flute: 0.7, drone: 0.9, bars: 6 },
};
const STEPS = 16;
const FADE_SECONDS = 3.5;
const LOOKAHEAD = 0.25;
/** Drum, strings and flute meet by chance, and then reach 1.15 together. Above 1 the speakers crackle. */
const LEVEL = 0.75;

export function pitch(mode: keyof typeof MODES, tonic: number, degree: number): number {
  const scale = MODES[mode];
  const octave = Math.floor(degree / scale.length);
  return tonic * 2 ** (octave + scale[degree - octave * scale.length]! / 1200);
}

/** Next melody step: mostly neighbours, pulled back when it strays, resting on the tonic or fifth at the end of a bar. */
export function nextDegree(degree: number, step: number, random: () => number): number {
  if (step === 0) return random() < 0.6 ? 0 : 4;
  const pull = degree > 7 ? -1 : degree < -2 ? 1 : 0;
  const move = random() < 0.72 ? (random() < 0.5 ? -1 : 1) : random() < 0.5 ? -2 : 2;
  return Math.max(-4, Math.min(10, degree + move + pull));
}

/** One mood playing into its own gain, so two can overlap during a change. */
class Player {
  readonly out: GainNode;
  #next: number;
  #step = 0;
  #bar = 0;
  #degree = 0;
  #drone: OscillatorNode[] = [];
  done = false;

  constructor(private readonly ctx: AudioContext, into: AudioNode, private readonly style: Style, private readonly kit: Instruments) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.gain.linearRampToValueAtTime(LEVEL, ctx.currentTime + FADE_SECONDS);
    this.out.connect(into);
    this.#next = ctx.currentTime + 0.15;
    const filter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 420, Q: 0.6 });
    const level = new GainNode(ctx, { gain: 0.055 * style.drone });
    filter.connect(level).connect(this.out);
    for (const [ratio, detune] of [[0.5, -4], [0.5, 5], [0.75, 0], [1, 3]] as const) {
      const oscillator = new OscillatorNode(ctx, { type: "sawtooth", frequency: style.tonic * ratio, detune });
      oscillator.connect(filter);
      oscillator.start();
      this.#drone.push(oscillator);
    }
  }

  schedule(): void {
    const eighth = 60 / this.style.beatsPerMinute / 2;
    while (!this.done && this.#next < this.ctx.currentTime + LOOKAHEAD) {
      this.#play(this.#next, eighth);
      // A little swing keeps the grid from sounding like a machine.
      this.#next += eighth * (this.#step % 2 ? 0.94 : 1.06);
      this.#step = (this.#step + 1) % STEPS;
      if (this.#step === 0 && ++this.#bar === this.style.bars) this.fade();
    }
  }
  fade(): void {
    this.done = true;
    const now = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setValueAtTime(this.out.gain.value, now);
    this.out.gain.linearRampToValueAtTime(0, now + FADE_SECONDS);
    for (const oscillator of this.#drone) oscillator.stop(now + FADE_SECONDS);
    setTimeout(() => this.out.disconnect(), FADE_SECONDS * 1000 + 200);
  }

  #play(at: number, eighth: number): void {
    const { style, kit, out } = this;
    const stroke = style.drums[this.#step];
    if (stroke === "D") kit.low(at, style.drumLevel, out);
    else if (stroke === "t" || stroke === "k") kit.rim(at, style.drumLevel * (stroke === "t" ? 0.5 : 0.26), out);
    const resting = this.#bar % 4 === 3 && this.#step > 9;
    if (!resting && Math.random() < style.density * (this.#step % 4 === 0 ? 1.5 : 1)) {
      this.#degree = nextDegree(this.#degree, this.#step, Math.random);
      const note = pitch(style.mode, style.tonic, this.#degree);
      kit.pluck(at, note, 0.24 + Math.random() * 0.1, out);
      // The quick repeated stroke of the oud.
      if (Math.random() < 0.12) kit.pluck(at + eighth / 2, note, 0.16, out);
    }
    if (this.#step === 0 && this.#bar % 2 === 1 && Math.random() < style.flute) this.#phrase(at, eighth);
  }
  #phrase(at: number, eighth: number): void {
    let degree = 7 + Math.floor(Math.random() * 3);
    let time = at;
    for (let i = 0; i < 4; i++) {
      const length = eighth * (2 + Math.floor(Math.random() * 3));
      this.kit.flute(time, pitch(this.style.mode, this.style.tonic, degree), length, 0.085, this.out);
      time += length;
      degree = Math.max(4, degree + (Math.random() < 0.65 ? -1 : 1));
    }
  }
}

class Instruments {
  readonly #string: AudioBuffer;
  readonly #noise: AudioBuffer;
  static readonly #BASE = 146.83;

  constructor(private readonly ctx: AudioContext) {
    this.#string = this.#pluckedString(Instruments.#BASE, 2.4);
    this.#noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.#noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  /** Karplus-Strong: a burst of noise in a short, damped delay line becomes a plucked string. */
  #pluckedString(frequency: number, seconds: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, Math.floor(seconds * rate), rate);
    const data = buffer.getChannelData(0);
    const period = Math.round(rate / frequency);
    for (let i = 0; i < period; i++) data[i] = (Math.random() * 2 - 1) * 0.9;
    // Softening the burst gives the round attack of a quill on gut strings.
    for (let pass = 0; pass < 3; pass++) for (let i = 1; i < period; i++) data[i] = (data[i]! + data[i - 1]!) / 2;
    for (let i = period; i < data.length; i++) data[i] = 0.4975 * (data[i - period]! + data[i - period + 1]!);
    return buffer;
  }
  pluck(at: number, frequency: number, level: number, out: AudioNode): void {
    const source = new AudioBufferSourceNode(this.ctx, { buffer: this.#string, playbackRate: frequency / Instruments.#BASE });
    source.connect(new GainNode(this.ctx, { gain: level * 2.2 })).connect(out);
    source.start(at);
  }
  flute(at: number, frequency: number, length: number, level: number, out: AudioNode): void {
    const gain = new GainNode(this.ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.09);
    gain.gain.setValueAtTime(level * 0.85, at + length * 0.75);
    gain.gain.linearRampToValueAtTime(0, at + length + 0.08);
    gain.connect(out);
    const end = at + length + 0.1;
    const tone = new OscillatorNode(this.ctx, { type: "triangle", frequency: frequency * 0.97 });
    tone.frequency.setValueAtTime(frequency * 0.97, at);
    tone.frequency.exponentialRampToValueAtTime(frequency, at + 0.07);
    const vibrato = new OscillatorNode(this.ctx, { frequency: 5.2 });
    vibrato.connect(new GainNode(this.ctx, { gain: frequency * 0.007 })).connect(tone.frequency);
    tone.connect(gain);
    const breath = new AudioBufferSourceNode(this.ctx, { buffer: this.#noise, loop: true });
    breath.connect(new BiquadFilterNode(this.ctx, { type: "bandpass", frequency: frequency * 2, Q: 6 })).connect(new GainNode(this.ctx, { gain: 0.5 })).connect(gain);
    for (const node of [tone, vibrato, breath]) { node.start(at); node.stop(end); }
  }
  low(at: number, level: number, out: AudioNode): void {
    const gain = new GainNode(this.ctx, { gain: level });
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.38);
    const skin = new OscillatorNode(this.ctx, { frequency: 105 });
    skin.frequency.setValueAtTime(105, at);
    skin.frequency.exponentialRampToValueAtTime(58, at + 0.16);
    skin.connect(gain).connect(out);
    skin.start(at);
    skin.stop(at + 0.4);
  }
  rim(at: number, level: number, out: AudioNode): void {
    const gain = new GainNode(this.ctx, { gain: level });
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.07);
    const source = new AudioBufferSourceNode(this.ctx, { buffer: this.#noise });
    source.connect(new BiquadFilterNode(this.ctx, { type: "bandpass", frequency: 2300, Q: 1.8 })).connect(gain).connect(out);
    source.start(at, Math.random() * 0.8, 0.09);
  }
}

export class Music {
  #mood: Mood = "silence";
  #players: Player[] = [];
  readonly #kit: Instruments;
  readonly #timer: number;

  constructor(private readonly ctx: AudioContext, private readonly out: AudioNode) {
    this.#kit = new Instruments(ctx);
    this.#timer = window.setInterval(() => this.#schedule(), 90);
  }
  dispose(): void { clearInterval(this.#timer); }

  setMood(mood: Mood): void {
    if (mood === this.#mood) return;
    this.#mood = mood;
    for (const player of this.#players) if (!player.done) player.fade();
    if (mood !== "silence") this.#players.push(new Player(this.ctx, this.out, STYLES[mood], this.#kit));
  }
  #schedule(): void {
    if (this.ctx.state !== "running") return;
    for (const player of this.#players) player.schedule();
    this.#players = this.#players.filter((player) => !player.done);
  }
}
