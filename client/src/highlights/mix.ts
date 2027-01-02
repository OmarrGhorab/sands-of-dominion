import { files, loopable, type Recorded } from "../audio/samples";
import { DROP, LENGTH } from "./plan";
import type { Score } from "./score";
import type { Bed, Noise } from "./sounds";

const RATE = 48_000;
/** Loudness of the whole as an average, close to what the apps turn every video to. */
const LEVEL = 0.16;
const PEAK = 0.92;

export interface Sounds { score: Score; noises: readonly Noise[]; beds: readonly Bed[]; /** When each cut comes. */ cuts: readonly number[]; /** A line of the narrator over the end card, as a file. */ line?: string }

/** Plays everything that belongs to a clip into one piece of sound, faster than it can be heard. */
export async function mix({ score, noises, beds, cuts, line }: Sounds, length = LENGTH): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, length * RATE, RATE);
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -10, ratio: 12, attack: 0.003, release: 0.15 });
  limiter.connect(ctx.destination);
  const bus = (level: number): GainNode => { const gain = new GainNode(ctx, { gain: level }); gain.connect(limiter); return gain; };
  const [music, effects] = [bus(0.8), bus(0.75)];

  const names = [...new Set<Recorded>([...noises.map(({ name }) => name), ...beds.map(({ name }) => name)])];
  const takes = new Map(await Promise.all(names.map(async (name) => [name, (await Promise.all(files(name).map((file) => load(ctx, file)))).flatMap((take) => take ?? [])] as const)));
  const [piece, voice] = await Promise.all([load(ctx, `/music/${score.track}.mp3`), line ? load(ctx, line) : undefined]);

  if (piece) {
    const source = new AudioBufferSourceNode(ctx, { buffer: piece });
    source.connect(music);
    source.start(0, score.from, length);
    const { gain } = music;
    gain.setValueAtTime(0, 0);
    gain.linearRampToValueAtTime(0.8, 0.12);
    // The held breath before the blow falls.
    gain.setValueAtTime(0.8, DROP - 0.5);
    gain.linearRampToValueAtTime(0.22, DROP - 0.3);
    gain.setValueAtTime(0.22, DROP - 0.02);
    gain.linearRampToValueAtTime(0.95, DROP);
    gain.setValueAtTime(0.95, length - 0.8);
    gain.linearRampToValueAtTime(0, length - 0.02);
  }
  noises.forEach(({ at, name, loudness, pan, pace }, i) => {
    const buffers = takes.get(name);
    if (!buffers?.length) return;
    const source = new AudioBufferSourceNode(ctx, { buffer: buffers[i % buffers.length]!, playbackRate: pace * (0.95 + (i % 7) * 0.016) });
    const air = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 1200 + 15000 * loudness });
    source.connect(air).connect(new StereoPannerNode(ctx, { pan })).connect(new GainNode(ctx, { gain: loudness })).connect(effects);
    source.start(at);
  });
  for (const { from, to, name, loudness } of beds) {
    const buffer = takes.get(name)?.[0];
    if (!buffer) continue;
    const source = new AudioBufferSourceNode(ctx, { buffer: loopable(buffer, 1.5), loop: true });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setTargetAtTime(loudness, from, 0.08);
    gain.gain.setTargetAtTime(0, to - 0.05, 0.08);
    source.connect(gain).connect(effects);
    source.start(from, (from * 1.7) % 5, to - from + 0.5);
  }
  for (const at of cuts) if (at > 0 && at < length) sweep(ctx, effects, at - 0.16, 0.34, 0.1, 500, 2400);
  sweep(ctx, effects, DROP - 1.5, 1.48, 0.3, 250, 5200);
  boom(ctx, effects, DROP);
  if (voice) {
    const at = (cuts.at(-1) ?? 0) + 0.7;
    const source = new AudioBufferSourceNode(ctx, { buffer: voice });
    source.connect(new GainNode(ctx, { gain: 1.1 })).connect(limiter);
    source.start(at);
    for (const { gain } of [music, effects]) { gain.setTargetAtTime(0.4, at - 0.1, 0.1); gain.setTargetAtTime(0.9, at + voice.duration, 0.3); }
  }
  return level(await ctx.startRendering());
}

/** A file that is missing costs its sound, never the clip. */
async function load(ctx: OfflineAudioContext, file: string): Promise<AudioBuffer | undefined> {
  try {
    const answer = await fetch(file);
    return answer.ok ? await ctx.decodeAudioData(await answer.arrayBuffer()) : undefined;
  } catch { return undefined; }
}

/** Air that rushes past: between two cuts, and towards the moment. */
function sweep(ctx: OfflineAudioContext, into: AudioNode, at: number, seconds: number, level: number, low: number, high: number): void {
  const noise = ctx.createBuffer(1, Math.ceil(seconds * RATE), RATE);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = new AudioBufferSourceNode(ctx, { buffer: noise });
  const band = new BiquadFilterNode(ctx, { type: "bandpass", Q: 0.9, frequency: low });
  band.frequency.setValueAtTime(low, at);
  band.frequency.exponentialRampToValueAtTime(high, at + seconds);
  const gain = new GainNode(ctx, { gain: 0 });
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + seconds * 0.9);
  gain.gain.linearRampToValueAtTime(0, at + seconds);
  source.connect(band).connect(gain).connect(into);
  source.start(at);
}

/** The blow that is felt more than heard. */
function boom(ctx: OfflineAudioContext, into: AudioNode, at: number): void {
  const tone = new OscillatorNode(ctx, { frequency: 78 });
  tone.frequency.setValueAtTime(78, at);
  tone.frequency.exponentialRampToValueAtTime(31, at + 0.9);
  const gain = new GainNode(ctx, { gain: 0 });
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(1, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.9);
  tone.connect(gain).connect(into);
  tone.start(at);
  tone.stop(at + 2);
}

/** Brings the whole to one loudness, without anything being cut off at the top. */
function level(sound: AudioBuffer): AudioBuffer {
  const channels = Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i));
  let [sum, peak] = [0, 0];
  for (const samples of channels) for (const value of samples) { sum += value * value; peak = Math.max(peak, Math.abs(value)); }
  const average = Math.sqrt(sum / (sound.length * channels.length));
  if (average === 0) return sound;
  const gain = Math.min(LEVEL / average, 3);
  // Peaks that would go over are bent, which is heard far less than turning everything down for them.
  for (const samples of channels) for (let i = 0; i < samples.length; i++) samples[i] = peak * gain > PEAK ? PEAK * Math.tanh((samples[i]! * gain) / PEAK) : samples[i]! * gain;
  return sound;
}
