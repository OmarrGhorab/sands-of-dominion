import { Reject } from "../generated/interface.ts";
import { Simulation } from "./module.ts";
import type { Recorded, Recording, Start } from "./protocol.ts";

/** A save this often makes jumping back quick. */
const CHECKPOINT_TICKS = 2400;

export async function begin(wasm: WebAssembly.Module, start: Start): Promise<Simulation> {
  const made = "save" in start ? await Simulation.load(wasm, start.save) : await Simulation.create(wasm, start.config);
  for (const words of start.setup ?? []) {
    const reason = made.command(0, words);
    if (reason !== Reject.ok) throw new Error(`The map refused a part of itself (${reason}: ${words.join(" ")})`);
  }
  return made;
}

/** A recorded match that can be run to any of its ticks. Past the last one the world goes on, and nobody gives orders. */
export class Playback {
  readonly #wasm: WebAssembly.Module;
  readonly #commands: readonly Recorded[];
  readonly #checkpoints: { tick: number; next: number; save: Uint8Array }[] = [];
  #sim: Simulation;
  #tick = 0;
  #next = 0;

  private constructor(wasm: WebAssembly.Module, sim: Simulation, recording: Recording) {
    this.#wasm = wasm;
    this.#sim = sim;
    this.#commands = recording.commands;
  }

  static async open(wasm: WebAssembly.Module, recording: Recording): Promise<Playback> {
    return new Playback(wasm, await begin(wasm, recording.start), recording);
  }

  get sim(): Simulation { return this.#sim; }
  /** Ticks since the recording began. */
  get tick(): number { return this.#tick; }

  step(): void {
    if (this.#tick % CHECKPOINT_TICKS === 0 && !this.#checkpoints.some((one) => one.tick === this.#tick)) this.#checkpoints.push({ tick: this.#tick, next: this.#next, save: this.#sim.save() });
    for (; this.#next < this.#commands.length && this.#commands[this.#next]![0] <= this.#tick; this.#next++) {
      const [, player, ...words] = this.#commands[this.#next]!;
      this.#sim.command(player, words);
    }
    this.#sim.step();
    this.#tick++;
  }

  async seek(goal: number): Promise<void> {
    const from = this.#checkpoints.filter((one) => one.tick <= goal).at(-1);
    if (from && (goal < this.#tick || from.tick > this.#tick)) {
      this.#sim = await begin(this.#wasm, { save: from.save });
      this.#tick = from.tick;
      this.#next = from.next;
    }
    while (this.#tick < goal) this.step();
  }
}
