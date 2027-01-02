import { effect, signal } from "@preact/signals";
import type { MessageKey } from "../localization";
import type { SettingsStore, Volume } from "../ui/settings";
import { Music, type Mood } from "./music";
import { files, isBed, isRecorded, loopable, type Bed, type Recorded } from "./samples";
import { Speaker, type Kind, type Spoken } from "./speech";
import { renderSound, SIGNALS, type Signal } from "./synth";
import { admit, hear, type Voice } from "./voices";

export type Sound = Signal | Recorded;
const PRIORITY: Partial<Record<Sound, number>> = { bell: 9, warning: 9, horn: 9, collapse: 8, boulder: 6, catapult: 6, lion: 6, gate: 5, ignite: 5, cry: 3, neigh: 3, camel: 3, swordClash: 2, arrow: 2, shieldHit: 2, arrowHit: 1, hammer: 1, chop: 1, pick: 1, hooves: 1, march: 1, dog: 1, sheep: 1, hen: 1, rooster: 1, cow: 1, donkey: 1, crow: 1, wings: 1, children: 1 };
/** Sounds that carry information the player would miss without hearing them. */
const SUBTITLES: Partial<Record<Sound, MessageKey>> = { bell: "sound.bell", horn: "sound.horn", collapse: "sound.collapse", boulder: "sound.boulder", ignite: "sound.ignite", catapult: "sound.catapult", gate: "sound.gate", hooves: "sound.hooves", lion: "sound.lion", swordClash: "sound.swordClash" };
const SUBTITLE_MS = 2600;
/** How far music and the world step back while somebody tells something. */
const HUSHED = 0.4;
/** The alarm bell rings before the narrator says what it is about. */
const NEWS_DELAY = 0.45;

export interface Subtitle { id: number; key: MessageKey; side: "left" | "center" | "right" }
export interface Listener { x: number; y: number; zoom: number; /** Quarter turns. */ rotation: number }
interface Playing extends Voice { stop: () => void }

/**
 * Plays sounds, music and speech by category. Starts on the first click or key, because browsers forbid sound before
 * that; calls made earlier are simply silent.
 */
export class AudioEngine {
  readonly subtitles = signal<readonly Subtitle[]>([]);
  readonly speaker = new Speaker({ play: (id, kind) => this.#speak(id, kind), hush: () => this.#hush(), now: () => performance.now(), random: Math.random });
  listener: Listener = { x: 0, y: 0, zoom: 1, rotation: 0 };

  #ctx: AudioContext | undefined;
  #buses: Record<Volume, GainNode> | undefined;
  /** Everything but the interface and the voices, to turn it down under speech. */
  #world: GainNode | undefined;
  #speech: { source: AudioBufferSourceNode; gain: GainNode } | undefined;
  #music: Music | undefined;
  #mood: Mood = "silence";
  #nextSubtitle = 1;
  /** Counts lines, so that one still loading knows when it is no longer wanted. */
  #asked = 0;
  readonly #buffers = new Map<Sound, Promise<AudioBuffer[]> | AudioBuffer[]>();
  readonly #voices = new Set<Playing>();
  readonly #beds = new Map<Bed, GainNode>();
  readonly #abort = new AbortController();
  #unwatch: (() => void) | undefined;

  constructor(private readonly settings: SettingsStore) {
    for (const type of ["pointerup", "keydown"]) addEventListener(type, () => void this.#start(), { signal: this.#abort.signal, capture: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { this.#music?.pause(); void this.#ctx?.suspend(); } else { void this.#ctx?.resume(); this.#music?.resume(); }
    }, { signal: this.#abort.signal });
  }

  dispose(): void {
    this.#abort.abort();
    this.#unwatch?.();
    this.speaker.silence();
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
      if (!buffer) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(made);
      source.start(0, Math.random() * buffer.duration);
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
    const world = (this.#world = bus(master));
    const buses = (this.#buses = { master, music: bus(world), effects: bus(world), ambience: bus(world), voice: bus(master), interface: bus(master) });
    this.#unwatch = effect(() => {
      const { volumes, muted } = this.settings.signal.value;
      // Squared, because hearing is closer to logarithmic than linear.
      for (const name of Object.keys(buses) as Volume[]) buses[name].gain.setTargetAtTime(name === "master" && muted ? 0 : volumes[name] ** 2, ctx.currentTime, 0.03);
    });
    this.#music = new Music(ctx, buses.music);
    this.#music.setMood(this.#mood);
    for (const name of SIGNALS) void this.#load(name);
  }

  async #load(name: Sound): Promise<AudioBuffer[]> {
    const known = this.#buffers.get(name);
    if (known) return known;
    const loading = isRecorded(name)
      ? Promise.all(files(name).map((file) => this.#fetch(file))).then((takes) => takes.flatMap((take) => (take ? [isBed(name) ? loopable(take, 1.5) : take] : [])))
      : renderSound(name, this.#ctx!.sampleRate);
    this.#buffers.set(name, loading);
    const takes = await loading;
    this.#buffers.set(name, takes);
    return takes;
  }
  /** A missing or broken file costs its sound, never the game. */
  async #fetch(file: string): Promise<AudioBuffer | undefined> {
    try {
      const answer = await fetch(file);
      return answer.ok ? await this.#ctx!.decodeAudioData(await answer.arrayBuffer()) : undefined;
    } catch { return undefined; }
  }

  async #speak(id: Spoken, kind: Kind): Promise<number | undefined> {
    const ctx = this.#ctx;
    const { muted, volumes } = this.settings.value;
    if (!ctx || ctx.state !== "running" || muted || !volumes.voice || !volumes.master) return undefined;
    const asked = ++this.#asked;
    const buffer = await this.#fetch(`/voices/${id}.mp3`);
    if (!buffer || asked !== this.#asked) return undefined;
    const delay = kind === "news" ? NEWS_DELAY : 0;
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const gain = new GainNode(ctx);
    source.connect(gain).connect(this.#buses!.voice);
    source.start(ctx.currentTime + delay);
    this.#speech = { source, gain };
    if (kind !== "answer") this.#world!.gain.setTargetAtTime(HUSHED, ctx.currentTime, 0.12);
    return (delay + buffer.duration) * 1000;
  }
  #hush(): void {
    this.#asked++;
    const ctx = this.#ctx;
    if (!ctx || !this.#speech) return;
    const { source, gain } = this.#speech;
    this.#speech = undefined;
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    source.stop(ctx.currentTime + 0.2);
    this.#world!.gain.setTargetAtTime(1, ctx.currentTime, 0.5);
  }

  #emit(name: Sound, loudness: number, pan: number): void {
    const ctx = this.#ctx;
    if (!ctx || ctx.state !== "running") return;
    const takes = this.#buffers.get(name);
    if (!takes) {
      // The first use loads the sound. It plays when it is ready, unless that is too late to belong to what is seen.
      const asked = ctx.currentTime;
      void this.#load(name).then(() => { if (ctx.state === "running" && ctx.currentTime - asked < 0.4) this.#emit(name, loudness, pan); });
      return;
    }
    if (takes instanceof Promise) return;
    const priority = PRIORITY[name] ?? 4;
    if (!takes.length) return;
    const verdict = admit([...this.#voices], { name, priority, loudness });
    if (verdict === "skip") return;
    if (verdict !== "free") verdict.stop();

    const source = ctx.createBufferSource();
    source.buffer = takes[Math.floor(Math.random() * takes.length)]!;
    const gain = ctx.createGain();
    gain.gain.value = loudness;
    const buses = this.#buses!;
    gain.connect(isRecorded(name) ? buses.effects : buses.interface);
    if (!isRecorded(name)) source.connect(gain);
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
