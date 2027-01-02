/** The music of the game: recorded pieces for every mood, streamed from `public/music`. Moods cross-fade. */
export type Mood = "silence" | "title" | "peace" | "tension" | "battle" | "victory" | "defeat";

interface Program { tracks: readonly string[]; /** Played once, and then nothing. */ once?: boolean; /** Seconds of quiet between two pieces, in which the world can be heard. */ rest: number }
export const PROGRAMS: Record<Exclude<Mood, "silence">, Program> = {
  title: { tracks: ["title"], rest: 4 },
  peace: { tracks: ["peace-1", "peace-2", "peace-3"], rest: 12 },
  tension: { tracks: ["tension-1", "tension-2"], rest: 3 },
  battle: { tracks: ["battle-1", "battle-2", "battle-3"], rest: 0 },
  victory: { tracks: ["victory"], once: true, rest: 0 },
  defeat: { tracks: ["defeat"], once: true, rest: 0 },
};
const FADE_SECONDS = 3;

/** A piece that was not the last one, if there is another. */
export function pickTrack(tracks: readonly string[], last: string | undefined, random: () => number): string {
  const others = tracks.filter((track) => track !== last);
  const choice = others.length ? others : tracks;
  return choice[Math.floor(random() * choice.length)]!;
}

/** One mood playing into its own gain, so two can overlap during a change. */
class Player {
  readonly #gain: GainNode;
  #element: HTMLAudioElement | undefined;
  #rest: ReturnType<typeof setTimeout> | undefined;
  #done = false;

  constructor(private readonly ctx: AudioContext, into: AudioNode, private readonly program: Program, private last: string | undefined) {
    this.#gain = new GainNode(ctx, { gain: 0 });
    this.#gain.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE_SECONDS / (program.once ? 6 : 2));
    this.#gain.connect(into);
    void this.#start();
  }
  get track(): string | undefined { return this.last; }

  async #start(): Promise<void> {
    const track = (this.last = pickTrack(this.program.tracks, this.last, Math.random));
    // Fetched whole, because the requests of an audio element ask for parts, which the store for playing offline can't give.
    // Played through an element all the same: a whole piece unpacked in memory takes 40 MB.
    const file = await fetch(`/music/${track}.mp3`).then((answer) => (answer.ok ? answer.blob() : undefined), () => undefined);
    if (!file || this.#done) return;
    const url = URL.createObjectURL(file);
    const element = (this.#element = new Audio(url));
    this.ctx.createMediaElementSource(element).connect(this.#gain);
    element.onended = () => {
      URL.revokeObjectURL(url);
      if (!this.#done && !this.program.once) this.#rest = setTimeout(() => void this.#start(), this.program.rest * 1000);
    };
    if (!document.hidden) this.resume();
  }
  pause(): void { this.#element?.pause(); }
  resume(): void { if (!this.#done && !this.#element?.ended) void this.#element?.play().catch(() => undefined); }
  fade(): void {
    if (this.#done) return;
    this.#done = true;
    clearTimeout(this.#rest);
    const { gain } = this.#gain;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, now + FADE_SECONDS);
    setTimeout(() => this.stop(), FADE_SECONDS * 1000 + 200);
  }
  stop(): void {
    this.#done = true;
    clearTimeout(this.#rest);
    this.#element?.pause();
    if (this.#element) URL.revokeObjectURL(this.#element.src);
    this.#gain.disconnect();
  }
}

export class Music {
  #mood: Mood = "silence";
  #player: Player | undefined;
  /** What each mood played last, so that the next fight does not begin with the same piece. */
  readonly #last = new Map<Mood, string | undefined>();

  constructor(private readonly ctx: AudioContext, private readonly out: AudioNode) {}
  dispose(): void { this.#player?.stop(); }

  setMood(mood: Mood): void {
    if (mood === this.#mood) return;
    this.#last.set(this.#mood, this.#player?.track);
    this.#mood = mood;
    this.#player?.fade();
    this.#player = mood === "silence" ? undefined : new Player(this.ctx, this.out, PROGRAMS[mood], this.#last.get(mood));
  }
  /** While the tab is hidden. */
  pause(): void { this.#player?.pause(); }
  resume(): void { this.#player?.resume(); }
}
