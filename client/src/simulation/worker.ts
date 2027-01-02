import { Reject } from "../generated/interface";
import { loadEngine } from "./load";
import type { Simulation } from "./module";
import { begin, Playback } from "./playback";
import type { Recorded, Recording, Reply, Request, Start } from "./protocol";

const TICK_MS = 50;
/** A view carries everything that happened since the last one, so fast matches need no more views than slow ones. */
const MAX_BEHIND_MS = 250;
/** The viewer who sees everything and rules nobody. In the editor its commands count as the first player's. */
const OBSERVER = 255;

const post = (reply: Reply, transfer: Transferable[] = []): void => postMessage(reply, { transfer });
const answer = (id: number, value: unknown, transfer: Transferable[] = []): void => post({ kind: "answer", id, value }, transfer);

let module: Promise<WebAssembly.Module> | undefined;
const compile = (): Promise<WebAssembly.Module> => (module ??= loadEngine().then((bytes) => WebAssembly.compile(bytes)));

class Match {
  readonly #live: Simulation | Playback;
  readonly #start: Start;
  readonly #viewer: number;
  readonly #replay: Recording | undefined;
  readonly #commands: Recorded[] = [];
  /** Ticks since the start of this match or this continuation of it. */
  #tick = 0;
  #speed = 1;
  #paused = false;
  #whole = true;
  #jump: Promise<void> = Promise.resolve();
  #due = performance.now();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(live: Simulation | Playback, start: Start, viewer: number, replay?: Recording) {
    this.#live = live;
    this.#start = start;
    this.#viewer = viewer;
    this.#replay = replay;
    this.publish(0);
    this.#pump();
  }

  get #sim(): Simulation { return this.#live instanceof Playback ? this.#live.sim : this.#live; }

  publish(tickMs: number): void {
    const words = this.#sim.view(this.#viewer, this.#whole);
    this.#whole = false;
    post({ kind: "view", words, tickMs, bytes: this.#sim.bytes }, [words.buffer]);
  }

  #step(): void {
    this.#live.step();
    this.#tick++;
  }

  #pump(): void {
    const now = performance.now();
    const length = TICK_MS / this.#speed;
    // A tab that slept must not come back to a burst of old ticks.
    if (now - this.#due > MAX_BEHIND_MS) this.#due = now;
    const ended = this.#replay !== undefined && this.#tick >= this.#replay.ticks;
    if (!this.#paused && !ended && this.#due <= now) {
      let steps = 0;
      do { this.#step(); steps++; this.#due += length; } while (this.#due <= performance.now() && steps < 20);
      this.publish((performance.now() - now) / steps);
    }
    this.#timer = setTimeout(() => guard(() => this.#pump()), this.#paused || ended ? 50 : Math.max(0, this.#due - performance.now()));
  }

  send(words: readonly number[]): number {
    const reason = this.#sim.command(this.#viewer === OBSERVER ? 0 : this.#viewer, words);
    if (reason === Reject.ok) {
      this.#commands.push([this.#tick, this.#viewer, ...words]);
      if (this.#paused) this.publish(0);
    }
    return reason;
  }

  pace(speed: number, paused: boolean): void { this.#speed = speed; this.#paused = paused; this.#due = performance.now(); }
  inspect(building: number): Int32Array<ArrayBuffer> | undefined { return this.#sim.inspect(this.#viewer, building); }
  checkBuild(kind: number, x: number, y: number, rotation: number): number { return this.#sim.checkBuild(this.#viewer, kind, x, y, rotation); }
  save(): Uint8Array<ArrayBuffer> { return this.#sim.save(); }
  castle(player: number): Int32Array<ArrayBuffer> { return this.#sim.castle(player); }
  record(): Recording { return this.#replay ?? { start: this.#start, commands: this.#commands, ticks: this.#tick }; }

  /** One jump after the other: each replaces the world. */
  seek(tick: number): Promise<void> { return (this.#jump = this.#jump.then(() => this.#seek(tick))); }

  async #seek(tick: number): Promise<void> {
    if (!(this.#live instanceof Playback)) return;
    clearTimeout(this.#timer);
    await this.#live.seek(Math.max(0, Math.min(tick, this.#replay?.ticks ?? 0)));
    this.#tick = this.#live.tick;
    this.#whole = true;
    this.#due = performance.now();
    this.publish(0);
    this.#pump();
  }
}

let match: Match | undefined;

function guard(work: () => void): void {
  try { work(); } catch (error) { fail(error); }
}
/** Any trap ends the instance. The page tells the player and offers the last save. */
function fail(error: unknown): void {
  match = undefined;
  post({ kind: "failed", message: error instanceof Error ? error.message : String(error) });
}

onmessage = ({ data }: MessageEvent<Request>): void => {
  if (data.kind === "start") {
    compile().then((wasm): Promise<Simulation | Playback> => (data.replay ? Playback.open(wasm, data.replay) : begin(wasm, data.start))).then((live) => { match = new Match(live, data.start, data.viewer, data.replay); }).catch(fail);
    return;
  }
  const running = match;
  if (!running) return;
  guard(() => {
    switch (data.kind) {
      case "send": answer(data.id, running.send(data.words)); break;
      case "inspect": answer(data.id, running.inspect(data.building)); break;
      case "checkBuild": answer(data.id, running.checkBuild(data.building, data.x, data.y, data.rotation)); break;
      case "save": { const save = running.save(); answer(data.id, save, [save.buffer]); break; }
      case "castle": answer(data.id, running.castle(data.player)); break;
      case "record": answer(data.id, running.record()); break;
      case "pace": running.pace(data.speed, data.paused); break;
      case "seek": running.seek(data.tick).catch(fail); break;
    }
  });
};
