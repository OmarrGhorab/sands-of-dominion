import { InspectRecord } from "../generated/interface.ts";
import { type Exports, Instance, type Source } from "./instance.ts";

/** One world in its own WebAssembly instance. Any trap is final: drop the instance. */
export class Simulation {
  readonly #sim: Exports;
  readonly #in: Instance;
  #world = 0n;

  private constructor(instance: Instance) { this.#in = instance; this.#sim = instance.sim; }

  /** `config` is described in docs/SIMULATION_DESIGN.md. */
  static async create(source: Source, config: readonly number[]): Promise<Simulation> {
    const made = new Simulation(await Instance.start(source));
    made.#world = made.#sim.sod_world_new(made.#in.words(config), config.length);
    if (made.#world === 0n) throw new Error("The simulation refused this match configuration");
    return made;
  }

  static async load(source: Source, save: Uint8Array): Promise<Simulation> {
    const made = new Simulation(await Instance.start(source));
    const at = made.#in.room(save.length);
    new Uint8Array(made.#sim.memory.buffer, at, save.length).set(save);
    made.#world = made.#sim.sod_load(at, save.length);
    if (made.#world === 0n) throw new Error("This save is damaged or from another version");
    return made;
  }

  /** What the instance has taken. WebAssembly memory only grows. */
  get bytes(): number { return this.#sim.memory.buffer.byteLength; }

  /** Returns a `Reject` code. */
  command(player: number, words: readonly number[]): number {
    return this.#sim.sod_command(this.#world, player, this.#in.words(words), words.length);
  }

  step(ticks = 1): void {
    if (this.#sim.sod_step(this.#world, ticks) !== 1) throw new Error("The simulation world is gone");
  }

  /** A copy of the viewer's view, safe to keep or transfer. */
  view(viewer: number, allTiles: boolean): Int32Array<ArrayBuffer> {
    const bound = this.#sim.sod_view_bound(this.#world);
    const at = this.#in.room(bound * 4);
    const count = this.#sim.sod_view(this.#world, viewer, allTiles ? 1 : 0, at, bound);
    if (count === 0) throw new Error("The simulation returned no view");
    return this.#in.read(at, count);
  }

  inspect(viewer: number, building: number): Int32Array<ArrayBuffer> | undefined {
    const at = this.#in.room(InspectRecord.words * 4);
    const count = this.#sim.sod_inspect(this.#world, viewer, building, at, InspectRecord.words);
    return count === 0 ? undefined : this.#in.read(at, count);
  }

  checkBuild(player: number, kind: number, x: number, y: number, rotation: number): number {
    return this.#sim.sod_check_build(this.#world, player, kind, x, y, rotation);
  }

  /** A `CastleHeader` and what it counts: one player's buildings and soldiers, for the next world. */
  castle(player: number): Int32Array<ArrayBuffer> {
    const bound = this.#sim.sod_castle_bound(this.#world);
    const at = this.#in.room(bound * 4);
    const count = this.#sim.sod_castle(this.#world, player, at, bound);
    if (count === 0) throw new Error("The simulation returned no castle");
    return this.#in.read(at, count);
  }

  save(): Uint8Array<ArrayBuffer> {
    const length = this.#sim.sod_save(this.#world);
    const at = this.#in.room(length);
    if (length === 0 || this.#sim.sod_save_read(this.#world, at, length) !== length) throw new Error("The simulation could not be saved");
    return new Uint8Array(this.#sim.memory.buffer, at, length).slice() as Uint8Array<ArrayBuffer>;
  }

  checksum(): string { return BigInt.asUintN(64, this.#sim.sod_checksum(this.#world)).toString(16).padStart(16, "0"); }
}
