import { ABI_VERSION, InspectRecord } from "../generated/interface.ts";

/** Exports of `engine/src/wasm/exports.blood`. Slices cross as pointer and length, `u64` as a BigInt. */
interface Exports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?(): void;
  blood_alloc(bytes: number, align: number): number;
  blood_free(pointer: number, bytes: number, align: number): void;
  sod_abi_version(): number;
  sod_world_new(config: number, length: number): bigint;
  sod_command(world: bigint, player: number, words: number, length: number): number;
  sod_step(world: bigint, ticks: number): number;
  sod_view_bound(world: bigint): number;
  sod_view(world: bigint, viewer: number, allTiles: number, out: number, length: number): number;
  sod_inspect(world: bigint, viewer: number, building: number, out: number, length: number): number;
  sod_check_build(world: bigint, player: number, kind: number, x: number, y: number, rotation: number): number;
  sod_castle_bound(world: bigint): number;
  sod_castle(world: bigint, player: number, out: number, length: number): number;
  sod_save(world: bigint): number;
  sod_save_read(world: bigint, out: number, length: number): number;
  sod_load(bytes: number, length: number): bigint;
  sod_checksum(world: bigint): bigint;
}

/** One world in its own WebAssembly instance. Any trap is final: drop the instance. */
export class Simulation {
  readonly #sim: Exports;
  #world = 0n;
  #scratch = 0;
  #scratchBytes = 0;

  private constructor(sim: Exports) { this.#sim = sim; }

  static async #start(source: BufferSource | WebAssembly.Module): Promise<Simulation> {
    const made = await WebAssembly.instantiate(source as BufferSource, {});
    const instance = (source instanceof WebAssembly.Module ? made : (made as WebAssembly.WebAssemblyInstantiatedSource).instance) as WebAssembly.Instance;
    const sim = instance.exports as unknown as Exports;
    sim.__wasm_call_ctors?.();
    const abi = sim.sod_abi_version();
    if (abi !== ABI_VERSION) throw new Error(`Simulation ABI ${abi}, client expects ${ABI_VERSION}`);
    return new Simulation(sim);
  }

  /** `config` is described in docs/SIMULATION_DESIGN.md. */
  static async create(source: BufferSource | WebAssembly.Module, config: readonly number[]): Promise<Simulation> {
    const made = await Simulation.#start(source);
    made.#world = made.#sim.sod_world_new(made.#words(config), config.length);
    if (made.#world === 0n) throw new Error("The simulation refused this match configuration");
    return made;
  }

  static async load(source: BufferSource | WebAssembly.Module, save: Uint8Array): Promise<Simulation> {
    const made = await Simulation.#start(source);
    const at = made.#room(save.length);
    new Uint8Array(made.#sim.memory.buffer, at, save.length).set(save);
    made.#world = made.#sim.sod_load(at, save.length);
    if (made.#world === 0n) throw new Error("This save is damaged or from another version");
    return made;
  }

  /** What the instance has taken. WebAssembly memory only grows. */
  get bytes(): number { return this.#sim.memory.buffer.byteLength; }

  /** Returns a `Reject` code. */
  command(player: number, words: readonly number[]): number {
    return this.#sim.sod_command(this.#world, player, this.#words(words), words.length);
  }

  step(ticks = 1): void {
    if (this.#sim.sod_step(this.#world, ticks) !== 1) throw new Error("The simulation world is gone");
  }

  /** A copy of the viewer's view, safe to keep or transfer. */
  view(viewer: number, allTiles: boolean): Int32Array<ArrayBuffer> {
    const bound = this.#sim.sod_view_bound(this.#world);
    const at = this.#room(bound * 4);
    const count = this.#sim.sod_view(this.#world, viewer, allTiles ? 1 : 0, at, bound);
    if (count === 0) throw new Error("The simulation returned no view");
    return new Int32Array(this.#sim.memory.buffer, at, count).slice() as Int32Array<ArrayBuffer>;
  }

  inspect(viewer: number, building: number): Int32Array<ArrayBuffer> | undefined {
    const at = this.#room(InspectRecord.words * 4);
    const count = this.#sim.sod_inspect(this.#world, viewer, building, at, InspectRecord.words);
    return count === 0 ? undefined : new Int32Array(this.#sim.memory.buffer, at, count).slice() as Int32Array<ArrayBuffer>;
  }

  checkBuild(player: number, kind: number, x: number, y: number, rotation: number): number {
    return this.#sim.sod_check_build(this.#world, player, kind, x, y, rotation);
  }

  /** A `CastleHeader` and what it counts: one player's buildings and soldiers, for the next world. */
  castle(player: number): Int32Array<ArrayBuffer> {
    const bound = this.#sim.sod_castle_bound(this.#world);
    const at = this.#room(bound * 4);
    const count = this.#sim.sod_castle(this.#world, player, at, bound);
    if (count === 0) throw new Error("The simulation returned no castle");
    return new Int32Array(this.#sim.memory.buffer, at, count).slice() as Int32Array<ArrayBuffer>;
  }

  save(): Uint8Array<ArrayBuffer> {
    const length = this.#sim.sod_save(this.#world);
    const at = this.#room(length);
    if (length === 0 || this.#sim.sod_save_read(this.#world, at, length) !== length) throw new Error("The simulation could not be saved");
    return new Uint8Array(this.#sim.memory.buffer, at, length).slice() as Uint8Array<ArrayBuffer>;
  }

  checksum(): string { return BigInt.asUintN(64, this.#sim.sod_checksum(this.#world)).toString(16).padStart(16, "0"); }

  /** Memory shared by all calls, grown when a call needs more. */
  #room(bytes: number): number {
    if (bytes > this.#scratchBytes) {
      if (this.#scratch) this.#sim.blood_free(this.#scratch, this.#scratchBytes, 16);
      this.#scratchBytes = Math.ceil(bytes * 1.25 / 16) * 16;
      this.#scratch = this.#sim.blood_alloc(this.#scratchBytes, 16) >>> 0;
      if (this.#scratch === 0) throw new Error("The simulation ran out of memory");
    }
    return this.#scratch;
  }

  #words(words: readonly number[]): number {
    const at = this.#room(words.length * 4);
    new Int32Array(this.#sim.memory.buffer, at, words.length).set(words);
    return at;
  }
}
