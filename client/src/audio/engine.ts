import { effect, signal } from "@preact/signals";
import type { MessageKey } from "../localization";
import type { SettingsStore, Volume } from "../ui/settings";
import { Music, type Mood } from "./music";
import { renderSound, type Bed, type Sound } from "./synth";
import { admit, hear, type Voice } from "./voices";

const PRIORITY: Partial<Record<Sound, number>> = { bell: 9, warning: 9, collapse: 8, boulder: 6, catapult: 6, gate: 5, ignite: 5, neigh: 3, swordClash: 2, arrow: 2, hammer: 1, chop: 1, hooves: 1 };
const UI: ReadonlySet<Sound> = new Set<Sound>(["click", "tick", "tab", "denied", "open", "close", "coin", "place", "notify", "warning", "complete"]);
const ORDERS: ReadonlySet<Sound> = new Set<Sound>(["select", "order", "orderAttack"]);
/** Sounds that carry information the player would miss without hearing them. */
const SUBTITLES: Partial<Record<Sound, MessageKey>> = { bell: "sound.bell", collapse: "sound.collapse", boulder: "sound.boulder", ignite: "sound.ignite", catapult: "sound.catapult", gate: "sound.gate", hooves: "sound.hooves", swordClash: "sound.swordClash" };
const SUBTITLE_MS = 2600;

export interface Subtitle { id: number; key: MessageKey; side: "left" | "center" | "right" }
export interface Listener { x: number; y: number; zoom: number; /** Quarter turns. */ rotation: number }
interface Playing extends Voice { stop: () => void }

/**
 * Plays synthesized sounds by category. Starts on the first click or key, because browsers forbid sound before that;
 * calls made earlier are simply silent.
 */
export class AudioEngine {
  readonly subtitles = signal<readonly Subtitle[]>([]);
  listener: Listener = { x: 0, y: 0, zoom: 1, rotation: 0 };

  #ctx: AudioContext | undefined;
  #buses: Record<Volume, GainNode> | undefined;
  #music: Music | undefined;
  #mood: Mood = "silence";
  #nextSubtitle = 1;
  readonly #buffers = new Map<Sound, Promise<AudioBuffer[]> | AudioBuffer[]>();
  readonly #voices = new Set<Playing>();
  readonly #beds = new Map<Bed, GainNode>();
  readonly #abort = new AbortController();
  #unwatch: (() => void) | undefined;

  constructor(private readonly settings: SettingsStore) {
    for (const type of ["pointerup", "keydown"]) addEventListener(type, () => void this.#start(), { signal: this.#abort.signal, capture: true });
    document.addEventListener("visibilitychange", () => { if (document.hidden) void this.#ctx?.suspend(); else void this.#ctx?.resume(); }, { signal: this.#abort.signal });
  }

  dispose(): void {
    this.#abort.abort();
    this.#unwatch?.();
    this.#music?.dispose();
    void this.#ctx?.close();
  }

  /** Plays a sound without a place, such as a click. */
  play(name: Sound): void { this.#emit(name, 1, 0); }

  /** Plays a sound at a tile, panned and faded by where the camera looks. */
  playAt(name: Sound, x: number, y: number): void {
    const dx = x - this.listener.x;
    const dy = y - this.listener.y;
    // Screen right is south-east on the map at rotation 0 and turns with the camera.
    const turn = (this.listener.rotation * Math.PI) / 2 + Math.PI / 4;
    const { loudness, pan } = hear(Math.hypot(dx, dy), dx * Math.cos(turn) - dy * Math.sin(turn), this.listener.zoom);
    if (loudness > 0.02) this.#emit(name, loudness, pan);
  }

  setMood(mood: Mood): void {
    this.#mood = mood;
    this.#music?.setMood(mood);
  }

  /** Fades a background bed towards a level between 0 and 1. */
  setBed(name: Bed, level: number): void {
    const ctx = this.#ctx;
    if (!ctx) return;
    const gain = this.#beds.get(name);
    if (gain) { gain.gain.setTargetAtTime(level, ctx.currentTime, 0.9); return; }
    if (level < 0.02) return;
    const made = ctx.createGain();
    made.gain.value = 0;
    made.connect(this.#buses!.ambience);
    this.#beds.set(name, made);
    void this.#load(name).then(([buffer]) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer!;
      source.loop = true;
      source.connect(made);
      source.start(0, Math.random() * buffer!.duration);
    });
    made.gain.setTargetAtTime(level, ctx.currentTime, 0.9);
  }
  silenceBeds(): void { for (const name of this.#beds.keys()) this.setBed(name, 0); }

  async #start(): Promise<void> {
    // Some keys, such as Escape, do not count as a gesture that may start sound.
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    if (this.#ctx) { if (this.#ctx.state === "suspended" && !document.hidden) await this.#ctx.resume(); return; }
    const ctx = (this.#ctx = new AudioContext({ latencyHint: "interactive" }));
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -12, ratio: 8, attack: 0.004, release: 0.2 });
    limiter.connect(ctx.destination);
    const bus = (into: AudioNode): GainNode => { const gain = ctx.createGain(); gain.connect(into); return gain; };
    const master = bus(limiter);
    const buses = (this.#buses = { master, music: bus(master), effects: bus(master), ambience: bus(master), voice: bus(master), interface: bus(master) });
    this.#unwatch = effect(() => {
      const { volumes, muted } = this.settings.signal.value;
      // Squared, because hearing is closer to logarithmic than linear.
      for (const name of Object.keys(buses) as Volume[]) buses[name].gain.setTargetAtTime(name === "master" && muted ? 0 : volumes[name] ** 2, ctx.currentTime, 0.03);
    });
    this.#music = new Music(ctx, buses.music);
    this.#music.setMood(this.#mood);
    for (const name of UI) void this.#load(name);
  }

  async #load(name: Sound): Promise<AudioBuffer[]> {
    const known = this.#buffers.get(name);
    if (known) return known;
    const loading = renderSound(name, this.#ctx!.sampleRate);
    this.#buffers.set(name, loading);
    const takes = await loading;
    this.#buffers.set(name, takes);
    return takes;
  }

  #emit(name: Sound, loudness: number, pan: number): void {
    const ctx = this.#ctx;
    if (!ctx || ctx.state !== "running") return;
    const takes = this.#buffers.get(name);
    if (!takes || takes instanceof Promise) {
      // The first use renders the sound. It plays as soon as it is ready, a few milliseconds later.
      void this.#load(name).then(() => { if (ctx.state === "running") this.#emit(name, loudness, pan); });
      return;
    }
    const priority = PRIORITY[name] ?? 4;
    const verdict = admit([...this.#voices], { name, priority, loudness });
    if (verdict === "skip") return;
    if (verdict !== "free") verdict.stop();

    const source = ctx.createBufferSource();
    source.buffer = takes[Math.floor(Math.random() * takes.length)]!;
    const gain = ctx.createGain();
    gain.gain.value = loudness;
    const buses = this.#buses!;
    gain.connect(UI.has(name) ? buses.interface : ORDERS.has(name) ? buses.voice : buses.effects);
    if (UI.has(name) || ORDERS.has(name)) source.connect(gain);
    else {
      source.playbackRate.value = 0.94 + Math.random() * 0.12;
      // Air swallows high frequencies over distance.
      const air = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 900 + 15000 * loudness });
      source.connect(air).connect(new StereoPannerNode(ctx, { pan })).connect(gain);
    }
    const voice: Playing = {
      name, priority, loudness, startedAt: ctx.currentTime,
      stop: () => { this.#voices.delete(voice); gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02); source.stop(ctx.currentTime + 0.1); },
    };
    this.#voices.add(voice);
    source.onended = () => { this.#voices.delete(voice); gain.disconnect(); };
    source.start();
    this.#subtitle(name, pan, loudness);
  }

  #subtitle(name: Sound, pan: number, loudness: number): void {
    const key = SUBTITLES[name];
    if (!key || loudness < 0.25 || !this.settings.value.subtitles || this.subtitles.peek().some((shown) => shown.key === key)) return;
    const subtitle: Subtitle = { id: this.#nextSubtitle++, key, side: pan < -0.3 ? "left" : pan > 0.3 ? "right" : "center" };
    this.subtitles.value = [...this.subtitles.peek().slice(-2), subtitle];
    setTimeout(() => { this.subtitles.value = this.subtitles.peek().filter((shown) => shown.id !== subtitle.id); }, SUBTITLE_MS);
  }
}
