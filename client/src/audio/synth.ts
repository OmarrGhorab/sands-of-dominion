/**
 * The signals of the interface, made from oscillators and noise, rendered once into a buffer and then reused. They are
 * there before anything is downloaded.
 */
type Build = (kit: Kit) => void;
interface Recipe { seconds: number; /** Different takes, so repeated sounds do not machine-gun. */ takes?: number; build: Build }

class Kit {
  constructor(readonly ctx: OfflineAudioContext, readonly random: () => number) {}

  between(low: number, high: number): number { return low + (high - low) * this.random(); }

  #envelope(at: number, attack: number, decay: number, level: number): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    gain.connect(this.ctx.destination);
    return gain;
  }
  tone(frequency: number, at: number, decay: number, level: number, options: { type?: OscillatorType; to?: number; attack?: number } = {}): void {
    const oscillator = this.ctx.createOscillator();
    const attack = options.attack ?? 0.003;
    oscillator.type = options.type ?? "sine";
    oscillator.frequency.setValueAtTime(frequency, at);
    if (options.to) oscillator.frequency.exponentialRampToValueAtTime(options.to, at + attack + decay);
    oscillator.connect(this.#envelope(at, attack, decay, level));
    oscillator.start(at);
    oscillator.stop(at + attack + decay);
  }
  noise(at: number, decay: number, level: number, filter: { type: BiquadFilterType; from: number; to?: number; q?: number }, attack = 0.002): void {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer(attack + decay);
    const biquad = this.ctx.createBiquadFilter();
    biquad.type = filter.type;
    biquad.Q.value = filter.q ?? 0.8;
    biquad.frequency.setValueAtTime(filter.from, at);
    if (filter.to) biquad.frequency.exponentialRampToValueAtTime(filter.to, at + attack + decay);
    source.connect(biquad).connect(this.#envelope(at, attack, decay, level));
    source.start(at);
  }
  /** Struck metal: inharmonic partials that die at different speeds. */
  metal(base: number, at: number, decay: number, level: number, partials = [1, 2.76, 5.4, 8.93]): void {
    partials.forEach((ratio, i) => this.tone(base * ratio, at, decay / (1 + i * 0.7), level / (1 + i * 0.8)));
  }
  noiseBuffer(seconds: number): AudioBuffer {
    const buffer = this.ctx.createBuffer(1, Math.max(1, Math.ceil(seconds * this.ctx.sampleRate)), this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = this.random() * 2 - 1;
    return buffer;
  }
}

const RECIPES = {
  // Small wooden and brass objects.
  click: { seconds: 0.09, takes: 3, build: (k) => { k.noise(0, 0.03, 0.35, { type: "bandpass", from: k.between(1700, 2100), q: 3 }); k.tone(k.between(410, 440), 0, 0.05, 0.3, { type: "triangle", to: 260 }); } },
  tick: { seconds: 0.06, build: (k) => k.noise(0, 0.025, 0.4, { type: "bandpass", from: 3100, q: 5 }) },
  tab: { seconds: 0.16, takes: 2, build: (k) => { k.noise(0, 0.1, 0.22, { type: "bandpass", from: 900, to: 2600, q: 1.4 }, 0.02); k.tone(330, 0.05, 0.06, 0.16, { type: "triangle" }); } },
  denied: { seconds: 0.24, build: (k) => { k.tone(150, 0, 0.09, 0.5, { type: "triangle", to: 110 }); k.tone(128, 0.1, 0.11, 0.5, { type: "triangle", to: 92 }); } },
  open: { seconds: 0.34, build: (k) => { k.noise(0, 0.22, 0.2, { type: "bandpass", from: 500, to: 1700, q: 1.2 }, 0.05); k.metal(620, 0.1, 0.2, 0.1); } },
  close: { seconds: 0.26, build: (k) => { k.noise(0, 0.16, 0.2, { type: "bandpass", from: 1500, to: 420, q: 1.2 }, 0.02); k.tone(190, 0.08, 0.1, 0.25, { type: "triangle" }); } },
  coin: { seconds: 0.5, takes: 3, build: (k) => { for (let i = 0; i < 3; i++) k.metal(k.between(2100, 2900), i * k.between(0.05, 0.09), 0.22, 0.14, [1, 1.51, 2.3]); } },
  select: { seconds: 0.2, takes: 3, build: (k) => { k.metal(k.between(880, 960), 0, 0.14, 0.12, [1, 2.1]); k.noise(0, 0.05, 0.14, { type: "highpass", from: 3000 }); } },
  order: { seconds: 0.3, takes: 3, build: (k) => { k.tone(k.between(104, 112), 0, 0.17, 0.75, { to: 66 }); k.noise(0, 0.035, 0.28, { type: "lowpass", from: 1500 }); } },
  orderAttack: { seconds: 0.5, takes: 2, build: (k) => { for (const at of [0, 0.13]) { k.tone(116, at, 0.18, 0.8, { to: 62 }); k.noise(at, 0.05, 0.34, { type: "lowpass", from: 1900 }); } k.metal(k.between(500, 540), 0.13, 0.3, 0.08); } },
  place: { seconds: 0.5, takes: 3, build: (k) => { k.tone(92, 0, 0.2, 0.8, { to: 48 }); k.noise(0, 0.3, 0.45, { type: "lowpass", from: 1300, to: 220 }); k.noise(0.07, 0.1, 0.2, { type: "bandpass", from: 2400, q: 2 }); } },
  notify: { seconds: 1.1, build: (k) => { k.metal(587, 0, 0.9, 0.16, [1, 2, 3.01]); k.metal(880, 0.12, 0.8, 0.11, [1, 2]); } },
  warning: { seconds: 1, build: (k) => { k.metal(392, 0, 0.5, 0.24, [1, 2.4, 3.9]); k.metal(370, 0.24, 0.6, 0.24, [1, 2.4, 3.9]); } },
  complete: { seconds: 1.3, build: (k) => { [523, 659, 784].forEach((f, i) => k.metal(f, i * 0.1, 0.9, 0.15, [1, 2, 3])); } },
} satisfies Record<string, Recipe>;

export type Signal = keyof typeof RECIPES;
export const SIGNALS = Object.keys(RECIPES) as Signal[];

/** Small seeded generator, so every player hears the same set of takes. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PEAK = 0.95;
export async function renderSound(name: Signal, sampleRate: number): Promise<AudioBuffer[]> {
  const recipe: Recipe = RECIPES[name];
  return Promise.all(Array.from({ length: recipe.takes ?? 1 }, async (_, take) => {
    const ctx = new OfflineAudioContext(1, Math.ceil(recipe.seconds * sampleRate), sampleRate);
    recipe.build(new Kit(ctx, seeded(SIGNALS.indexOf(name) * 97 + take * 13 + 5)));
    const buffer = await ctx.startRendering();
    // Layers add up differently in every take. Turn a take down as a whole rather than let it clip.
    const samples = buffer.getChannelData(0);
    const peak = samples.reduce((high, value) => Math.max(high, Math.abs(value)), 0);
    if (peak > PEAK) for (let i = 0; i < samples.length; i++) samples[i]! *= PEAK / peak;
    return buffer;
  }));
}
