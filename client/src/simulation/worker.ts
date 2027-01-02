import { NEUTRAL, Reject, ViewHeaderRecord } from "../generated/interface";
import { loadEngine } from "./load";
import { Simulation } from "./module";
import type { Recorded, Recording, Reply, Request, Start, Verdict } from "./protocol";

const TICK_MS = 50;
/** A view carries everything that happened since the last one, so fast matches need no more views than slow ones. */
const MAX_BEHIND_MS = 250;
/** Replays keep a save this often, so that jumping back is quick. */
const CHECKPOINT_TICKS = 2400;
/** The viewer who sees everything and rules nobody. In the editor its commands count as the first player's. */
const OBSERVER = 255;

const post = (reply: Reply, transfer: Transferable[] = []): void => postMessage(reply, { transfer });
const answer = (id: number, value: unknown, transfer: Transferable[] = []): void => post({ kind: "answer", id, value }, transfer);

let module: Promise<WebAssembly.Module> | undefined;
const compile = (): Promise<WebAssembly.Module> => (module ??= loadEngine().then((bytes) => WebAssembly.compile(bytes)));

const create = async (start: Start): Promise<Simulation> => ("save" in start ? Simulation.load(await compile(), start.save) : Simulation.create(await compile(), start.config));
async function begin(start: Start): Promise<Simulation> {
  const made = await create(start);
  for (const words of start.setup ?? []) {
    const reason = made.command(0, words);
    if (reason !== Reject.ok) throw new Error(`The map refused a part of itself (${reason}: ${words.join(" ")})`);
  }
  return made;
}

/** A view costs more than the ticks between two of them, and a second more or less is all the difference. */
const TRIAL_STEP = 20;
async function judge(start: Start, ticks: number): Promise<Verdict> {
  const world = await create(start);
  for (const words of start.setup ?? []) {
    const refused = world.command(0, words);
    if (refused !== Reject.ok) return { refused, fell: false, ticks: 0 };
  }
  let tick = 0, winner: number = NEUTRAL;
  while (tick < ticks && winner === NEUTRAL) {
    world.step(TRIAL_STEP);
    tick += TRIAL_STEP;
    winner = ViewHeaderRecord.winnerTeam(world.view(OBSERVER, false), 0);
  }
  return { refused: Reject.ok, fell: winner === 0, ticks: tick };
}

class Match {
  #sim: Simulation;
  readonly #start: Start;
  readonly #viewer: number;
  readonly #replay: Recording | undefined;
  readonly #commands: Recorded[] = [];
  readonly #checkpoints: { tick: number; next: number; save: Uint8Array }[] = [];
  /** Ticks since the start of this match or this continuation of it. */
  #tick = 0;
  #next = 0;
  #speed = 1;
  #paused = false;
  #whole = true;
  #jump: Promise<void> = Promise.resolve();
  #due = performance.now();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(sim: Simulation, start: Start, viewer: number, replay?: Recording) {
    this.#sim = sim;
    this.#start = start;
    this.#viewer = viewer;
    this.#replay = replay;
    this.publish(0);
    this.#pump();
  }

  publish(tickMs: number): void {
    const words = this.#sim.view(this.#viewer, this.#whole);
    this.#whole = false;
    post({ kind: "view", words, tickMs, bytes: this.#sim.bytes }, [words.buffer]);
  }

  #step(): void {
    const replay = this.#replay;
    if (replay) {
      if (this.#tick % CHECKPOINT_TICKS === 0 && !this.#checkpoints.some((one) => one.tick === this.#tick)) this.#checkpoints.push({ tick: this.#tick, next: this.#next, save: this.#sim.save() });
      for (; this.#next < replay.commands.length && replay.commands[this.#next]![0] <= this.#tick; this.#next++) {
        const [, player, ...words] = replay.commands[this.#next]!;
        this.#sim.command(player, words);
      }
    }
    this.#sim.step();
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
  record(): Recording { return this.#replay ?? { start: this.#start, commands: this.#commands, ticks: this.#tick }; }

  /** One jump after the other: each replaces the world. */
  seek(tick: number): Promise<void> { return (this.#jump = this.#jump.then(() => this.#seek(tick))); }

  async #seek(tick: number): Promise<void> {
    clearTimeout(this.#timer);
    const goal = Math.max(0, Math.min(tick, this.#replay?.ticks ?? 0));
    const from = this.#checkpoints.filter((one) => one.tick <= goal).at(-1);
    if (from && (goal < this.#tick || from.tick > this.#tick)) {
      this.#sim = await begin({ save: from.save });
      this.#tick = from.tick;
      this.#next = from.next;
    }
    while (this.#tick < goal) this.#step();
    this.#whole = true;
    this.#due = performance.now();
    this.publish(0);
    this.#pump();
  }
}

let match: Match | undefined;
/** What was asked before the world was there. Undefined when no world is on its way. */
let early: Request[] | undefined;

function guard(work: () => void): void {
  try { work(); } catch (error) { fail(error); }
}
/** Any trap ends the instance. The page tells the player and offers the last save. */
function fail(error: unknown): void {
  match = early = undefined;
  post({ kind: "failed", message: error instanceof Error ? error.message : String(error) });
}

onmessage = ({ data }: MessageEvent<Request>): void => hear(data);

function hear(data: Request): void {
  if (data.kind === "trial") {
    judge(data.start, data.ticks).then((verdict) => answer(data.id, verdict)).catch(fail);
    return;
  }
  if (data.kind === "start") {
    early = [];
    begin(data.replay?.start ?? data.start).then((sim) => {
      match = new Match(sim, data.start, data.viewer, data.replay);
      const waiting = early!;
      early = undefined;
      waiting.forEach(hear);
    }).catch(fail);
    return;
  }
  const running = match;
  if (!running) { early?.push(data); return; }
  guard(() => {
    switch (data.kind) {
      case "send": answer(data.id, running.send(data.words)); break;
      case "inspect": answer(data.id, running.inspect(data.building)); break;
      case "checkBuild": answer(data.id, running.checkBuild(data.building, data.x, data.y, data.rotation)); break;
      case "save": { const save = running.save(); answer(data.id, save, [save.buffer]); break; }
      case "record": answer(data.id, running.record()); break;
      case "pace": running.pace(data.speed, data.paused); break;
      case "seek": running.seek(data.tick).catch(fail); break;
    }
  });
}
