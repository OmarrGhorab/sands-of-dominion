import { signal, type ReadonlySignal } from "@preact/signals";
import { TICKS_PER_SECOND } from "../generated/interface";
import type { Localization } from "../localization";
import type { World } from "../renderer";
import type { Recording } from "../simulation/protocol";
import { canFilm, film, type Shape } from "./film";
import type { Moment } from "./moments";
import { cuts, spanOf } from "./plan";
import { scoreFor } from "./score";
import { Search } from "./search";
import { lineFor, wordsFor } from "./words";

/** How far the clip of a match is. */
export type Stage =
  /** Waits for the player's word. */
  | { at: "offered" }
  | { at: "searching"; share: number }
  | { at: "filming"; share: number; /** Seconds to go, once that can be told. */ left: number | undefined; moment: Moment }
  | { at: "ready"; clip: Clip; /** Whether the match has another moment worth a clip. */ more: boolean }
  | { at: "failed" }
  /** This browser can't put a video together. */
  | { at: "unable" };
export interface Clip { moment: Moment; file: File; url: string; width: number }

interface StudioOptions {
  world: World;
  text: Localization;
  /** Whether the player wants a clip after every match. */
  wanted(): boolean;
  record(): Promise<Recording>;
  /** For tests, where the processor has to draw: a smaller and choppier clip. */
  shape?: { width: number; rate: number };
}

/** Pictures a second in the match below which filming would take too long to begin without being asked. */
const SMOOTH = 24;
const RATE = 30;
/** Time enough to see how fast this computer films. */
const TELLING = 0.04;

/** Makes the clips of one match, on this computer and after the match, so that playing costs nothing. */
export class Studio {
  /** Every picture as it is made. */
  readonly canvas = document.createElement("canvas");
  readonly #options: StudioOptions;
  readonly #stage = signal<Stage>({ at: "offered" });
  readonly #clips: Clip[] = [];
  #player = 0;
  #won = false;
  #foe: (player: number) => string | undefined = () => undefined;
  #opened = false;
  #shown = false;
  #search: Search | undefined;
  #moments: readonly Moment[] | undefined;
  /** The moment that is made or was made last. */
  #index = 0;
  #work: AbortController | undefined;

  constructor(options: StudioOptions) { this.#options = options; }

  get stage(): ReadonlySignal<Stage> { return this.#stage; }

  /** The match has ended for this player. Begins by itself where that is wanted and quick. */
  async open(player: number, won: boolean, foe: (player: number) => string | undefined): Promise<void> {
    if (this.#opened) return;
    [this.#opened, this.#player, this.#won, this.#foe] = [true, player, won, foe];
    const smooth = this.#options.world.stats.fps >= SMOOTH;
    if (!(await canFilm(this.#shape()))) this.#stage.value = { at: "unable" };
    else if (smooth && this.#options.wanted()) void this.make();
  }

  /** Whether the player looks at the clip. Nobody looks at the world behind it then, and the graphics card is free. */
  set shown(shown: boolean) { this.#shown = shown; this.#rest(); }

  /** Makes the clip, or goes on to the next moment when there is one already. */
  async make(): Promise<void> {
    if (this.#work) return;
    const { text, record } = this.#options;
    const work = (this.#work = new AbortController());
    const { signal: stop } = work;
    const say = (stage: Stage): void => { if (!stop.aborted) { this.#stage.value = stage; this.#rest(); } };
    try {
      if (!this.#search || !this.#moments) {
        say({ at: "searching", share: 0 });
        const recording = await record();
        stop.throwIfAborted();
        this.#search = new Search();
        this.#moments = await this.#search.moments(recording, this.#player, (share) => say({ at: "searching", share }));
      } else if (this.#stage.peek().at === "ready") this.#index = (this.#index + 1) % this.#moments.length;
      stop.throwIfAborted();
      const moment = this.#moments[this.#index]!;
      const known = this.#clips.find((clip) => clip.moment === moment);
      if (known) { this.#finish(known); return; }

      say({ at: "filming", share: 0, left: undefined, moment });
      const score = scoreFor(moment.kind, moment.tick);
      const plan = cuts(moment.kind, score.pulse, moment.before / TICKS_PER_SECOND);
      const [from, to] = spanOf(plan);
      const views = await this.#search.reel(moment.tick + Math.floor(from * TICKS_PER_SECOND), moment.tick + Math.ceil(to * TICKS_PER_SECOND));
      stop.throwIfAborted();
      const line = lineFor(moment, this.#won, text);
      const scene = { views, moment, player: this.#player, cuts: plan, score, words: wordsFor(moment, moment.foe === undefined ? undefined : this.#foe(moment.foe), text), ...(line ? { line } : {}) };
      const shape = this.#shape();
      let began: number | undefined;
      const made = await film(scene, shape, this.canvas, (share) => {
        began ??= performance.now();
        say({ at: "filming", share, moment, left: share < TELLING ? undefined : ((performance.now() - began) / 1000 / share) * (1 - share) });
      }, stop);
      const file = new File([made], `sands-of-dominion-day-${moment.day}.mp4`, { type: made.type });
      const clip = { moment, file, url: URL.createObjectURL(file), width: shape.width };
      this.#clips.push(clip);
      this.#finish(clip);
    } catch (error) {
      if (stop.aborted) return;
      console.error("The clip failed", error);
      say({ at: "failed" });
    } finally {
      if (this.#work === work) this.#work = undefined;
      this.#rest();
    }
  }

  stop(): void {
    this.#work?.abort();
    this.#work = undefined;
    // A search that is under way can't be asked to stop, only left alone.
    if (!this.#moments) { this.#search?.close(); this.#search = undefined; }
    const last = this.#clips.at(-1);
    if (last) { this.#index = this.#moments!.indexOf(last.moment); this.#finish(last); } else this.#stage.value = { at: "offered" };
    this.#rest();
  }

  dispose(): void {
    this.#work?.abort();
    this.#search?.close();
    for (const { url } of this.#clips) URL.revokeObjectURL(url);
  }

  #finish(clip: Clip): void { this.#stage.value = { at: "ready", clip, more: this.#moments!.length > 1 }; }
  #rest(): void { this.#options.world.resting = this.#shown && this.#stage.peek().at === "filming"; }
  #shape(): Shape {
    const { world: { stats }, shape } = this.#options;
    if (shape) return { ...shape, quality: "low", backend: stats.backend };
    const smooth = stats.fps >= SMOOTH;
    return { width: smooth ? 1080 : 720, rate: RATE, quality: smooth ? "high" : "medium", backend: stats.backend };
  }
}
