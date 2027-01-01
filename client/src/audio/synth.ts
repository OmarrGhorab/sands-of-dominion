/**
 * Every sound in the game is made here from oscillators and noise, rendered once into a buffer and then reused.
 * Nothing is sampled or downloaded.
 */
type Build = (kit: Kit) => void;
interface Recipe { seconds: number; /** Different takes, so repeated sounds do not machine-gun. */ takes?: number; build: Build }

class Kit {
  constructor(readonly ctx: OfflineAudioContext, readonly seconds: number, readonly random: () => number) {}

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
  /** Noise shaped by a slowly wandering filter and level, for beds such as wind and water. */
  bed(level: number, filter: { type: BiquadFilterType; low: number; high: number; q: number }, movement: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer(this.seconds);
    const biquad = this.ctx.createBiquadFilter();
    biquad.type = filter.type;
    biquad.Q.value = filter.q;
    const gain = this.ctx.createGain();
    const steps = Math.ceil(this.seconds / movement);
    for (let i = 0; i <= steps; i++) {
      biquad.frequency.linearRampToValueAtTime(this.between(filter.low, filter.high), i * movement);
      gain.gain.linearRampToValueAtTime(level * this.between(0.35, 1), i * movement);
    }
    source.connect(biquad).connect(gain).connect(this.ctx.destination);
    source.start(0);
  }
}

const RECIPES = {
  // Interface: small wooden and brass objects.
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
  // World.
  bell: { seconds: 2.6, build: (k) => { for (const at of [0, 0.55, 1.1]) k.metal(311, at, 1.4, 0.3, [0.5, 1, 1.19, 1.5, 2, 2.51, 3.01]); } },
  hammer: { seconds: 0.6, takes: 5, build: (k) => { k.metal(k.between(1050, 1350), 0, 0.42, 0.24, [1, 1.6, 2.85, 4.1]); k.noise(0, 0.02, 0.5, { type: "highpass", from: 2500 }); } },
  chop: { seconds: 0.3, takes: 4, build: (k) => { k.noise(0, 0.07, 0.7, { type: "bandpass", from: k.between(700, 950), q: 1.5 }); k.tone(k.between(170, 210), 0, 0.09, 0.5, { type: "triangle", to: 120 }); } },
  arrow: { seconds: 0.42, takes: 5, build: (k) => { k.tone(k.between(240, 300), 0, 0.07, 0.35, { type: "triangle", to: 130 }); k.noise(0.02, 0.28, 0.28, { type: "bandpass", from: k.between(3600, 4400), to: 1300, q: 4 }, 0.03); } },
  swordClash: { seconds: 0.55, takes: 6, build: (k) => { k.metal(k.between(1500, 2200), 0, 0.3, 0.2, [1, 1.34, 1.93, 2.71, 3.6]); k.noise(0, 0.05, 0.5, { type: "highpass", from: 3600 }); } },
  shieldHit: { seconds: 0.3, takes: 4, build: (k) => { k.tone(k.between(180, 230), 0, 0.12, 0.6, { type: "triangle", to: 90 }); k.noise(0, 0.07, 0.4, { type: "bandpass", from: 1100, q: 1 }); } },
  catapult: { seconds: 1.1, takes: 3, build: (k) => { for (let i = 0; i < 6; i++) k.noise(i * 0.045, 0.03, 0.18, { type: "bandpass", from: k.between(500, 900), q: 8 }); k.tone(120, 0.3, 0.25, 0.9, { to: 42 }); k.noise(0.3, 0.55, 0.5, { type: "bandpass", from: 900, to: 260, q: 0.9 }, 0.02); } },
  boulder: { seconds: 1.5, takes: 4, build: (k) => { k.tone(74, 0, 0.5, 1, { to: 30 }); k.noise(0, 0.7, 0.8, { type: "lowpass", from: 2600, to: 160 }); for (let i = 0; i < 9; i++) k.noise(k.between(0.15, 1.1), 0.06, k.between(0.06, 0.24), { type: "bandpass", from: k.between(700, 2400), q: 3 }); } },
  collapse: { seconds: 3.2, takes: 2, build: (k) => { k.tone(58, 0, 1.8, 1, { to: 26, attack: 0.05 }); k.noise(0, 2.7, 0.9, { type: "lowpass", from: 1900, to: 120 }, 0.08); for (let i = 0; i < 34; i++) k.noise(Math.pow(k.random(), 1.5) * 2.6, 0.09, k.between(0.08, 0.38), { type: "bandpass", from: k.between(260, 1900), q: 2.4 }); } },
  ignite: { seconds: 1.3, takes: 2, build: (k) => { k.noise(0, 1.1, 0.6, { type: "bandpass", from: 300, to: 1300, q: 0.7 }, 0.14); for (let i = 0; i < 14; i++) k.noise(k.between(0.15, 1.2), 0.02, k.between(0.1, 0.4), { type: "highpass", from: 2600 }); } },
  hooves: { seconds: 0.9, takes: 4, build: (k) => { for (const at of [0, 0.1, 0.27, 0.48, 0.58, 0.75]) { k.tone(k.between(120, 150), at, 0.05, 0.45, { to: 70 }); k.noise(at, 0.045, 0.3, { type: "bandpass", from: k.between(650, 850), q: 1.4 }); } } },
  neigh: { seconds: 1.1, takes: 2, build: (k) => { for (let i = 0; i < 11; i++) k.tone(k.between(820, 940) - i * 34, i * 0.075, 0.085, 0.16 * (1 - i / 14), { type: "sawtooth", to: 700 - i * 26, attack: 0.012 }); k.noise(0, 0.9, 0.07, { type: "bandpass", from: 2100, to: 900, q: 2 }, 0.1); } },
  gate: { seconds: 1.5, build: (k) => { for (let i = 0; i < 11; i++) k.metal(k.between(210, 270), i * 0.1, 0.1, 0.16, [1, 2.3, 3.7]); k.tone(70, 1.1, 0.3, 0.9, { to: 40 }); k.noise(1.1, 0.3, 0.5, { type: "lowpass", from: 800 }); } },
  // Beds, looped under the scene.
  wind: { seconds: 11, build: (k) => { k.bed(0.5, { type: "bandpass", low: 240, high: 640, q: 1.1 }, 1.1); k.bed(0.14, { type: "bandpass", low: 900, high: 1700, q: 3 }, 0.7); } },
  water: { seconds: 7, build: (k) => { k.bed(0.34, { type: "bandpass", low: 500, high: 900, q: 0.8 }, 0.35); k.bed(0.16, { type: "bandpass", low: 1600, high: 3000, q: 1.6 }, 0.16); for (let i = 0; i < 26; i++) k.tone(k.between(480, 1100), k.between(0.1, 6.6), 0.07, 0.05, { to: k.between(900, 1700) }); } },
  market: { seconds: 9, build: (k) => { k.bed(0.2, { type: "bandpass", low: 330, high: 620, q: 2.6 }, 0.19); k.bed(0.12, { type: "bandpass", low: 900, high: 1500, q: 3.4 }, 0.14); for (let i = 0; i < 16; i++) k.metal(k.between(1500, 2700), k.between(0, 8.4), 0.18, 0.025, [1, 1.6]); for (let i = 0; i < 9; i++) k.noise(k.between(0, 8.6), 0.07, 0.07, { type: "bandpass", from: 620, q: 2 }); } },
  birds: { seconds: 13, build: (k) => { for (let call = 0; call < 7; call++) { const at = k.between(0, 11.6); const base = k.between(2300, 3700); for (let i = 0; i < 3 + Math.floor(k.random() * 4); i++) k.tone(base * k.between(0.94, 1.1), at + i * 0.13, 0.07, 0.05, { to: base * k.between(1.1, 1.35), attack: 0.015 }); } } },
  battle: { seconds: 8, build: (k) => { k.bed(0.22, { type: "bandpass", low: 260, high: 560, q: 1.5 }, 0.22); for (let i = 0; i < 46; i++) { const at = k.between(0, 7.3); if (k.random() < 0.6) k.metal(k.between(1300, 2300), at, 0.22, k.between(0.02, 0.07), [1, 1.34, 1.93, 2.7]); else k.tone(k.between(110, 190), at, 0.1, k.between(0.07, 0.18), { type: "triangle", to: 80 }); } } },
  fire: { seconds: 6, build: (k) => { k.bed(0.34, { type: "lowpass", low: 260, high: 700, q: 0.6 }, 0.24); for (let i = 0; i < 90; i++) k.noise(k.between(0, 5.9), 0.012, k.between(0.05, 0.34), { type: "highpass", from: k.between(1700, 4200) }); } },
} satisfies Record<string, Recipe>;

export type Sound = keyof typeof RECIPES;
export type Bed = "wind" | "water" | "market" | "birds" | "battle" | "fire";
export const SOUNDS = Object.keys(RECIPES) as Sound[];
const BEDS: ReadonlySet<Sound> = new Set<Sound>(["wind", "water", "market", "birds", "battle", "fire"]);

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

/** Blends the end of a bed into its start so that the loop has no seam. */
function loopable(buffer: AudioBuffer, fade: number): AudioBuffer {
  const samples = Math.floor(fade * buffer.sampleRate);
  const length = buffer.length - samples;
  const looped = new AudioBuffer({ length, numberOfChannels: 1, sampleRate: buffer.sampleRate });
  const from = buffer.getChannelData(0);
  const to = looped.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const mix = i < samples ? i / samples : 1;
    to[i] = from[i]! * Math.sqrt(mix) + (i < samples ? from[length + i]! * Math.sqrt(1 - mix) : 0);
  }
  return looped;
}

const PEAK = 0.95;
export async function renderSound(name: Sound, sampleRate: number): Promise<AudioBuffer[]> {
  const recipe: Recipe = RECIPES[name];
  return Promise.all(Array.from({ length: recipe.takes ?? 1 }, async (_, take) => {
    const ctx = new OfflineAudioContext(1, Math.ceil(recipe.seconds * sampleRate), sampleRate);
    recipe.build(new Kit(ctx, recipe.seconds, seeded(SOUNDS.indexOf(name) * 97 + take * 13 + 5)));
    const buffer = await ctx.startRendering();
    // Layers add up differently in every take. Turn a take down as a whole rather than let it clip.
    const samples = buffer.getChannelData(0);
    const peak = samples.reduce((high, value) => Math.max(high, Math.abs(value)), 0);
    if (peak > PEAK) for (let i = 0; i < samples.length; i++) samples[i]! *= PEAK / peak;
    return BEDS.has(name) ? loopable(buffer, 1) : buffer;
  }));
}
