import { ABI_VERSION } from "../generated/interface.ts";

export type Source = BufferSource | WebAssembly.Module;

/** Exports of `engine/src/wasm/exports.blood`. Slices cross as pointer and length, `u64` as a BigInt. */
export interface Exports {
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
  sod_conquest_new(config: number, length: number): bigint;
  sod_conquest_command(war: bigint, words: number, length: number): number;
  sod_conquest_view(war: bigint, out: number, length: number): number;
  sod_conquest_castle(war: bigint, region: number, out: number, length: number): number;
  sod_conquest_battle(war: bigint, out: number, length: number): number;
  sod_conquest_save(war: bigint, out: number, length: number): number;
  sod_conquest_load(bytes: number, length: number): bigint;
}

/** One WebAssembly instance and the memory that its calls share. Any trap is final: drop the instance. */
export class Instance {
  readonly sim: Exports;
  #scratch = 0;
  #scratchBytes = 0;

  private constructor(sim: Exports) { this.sim = sim; }

  static async start(source: Source): Promise<Instance> {
    const made = await WebAssembly.instantiate(source as BufferSource, {});
    const instance = (source instanceof WebAssembly.Module ? made : (made as WebAssembly.WebAssemblyInstantiatedSource).instance) as WebAssembly.Instance;
    const sim = instance.exports as unknown as Exports;
    sim.__wasm_call_ctors?.();
    const abi = sim.sod_abi_version();
    if (abi !== ABI_VERSION) throw new Error(`Simulation ABI ${abi}, client expects ${ABI_VERSION}`);
    return new Instance(sim);
  }

  /** Memory shared by all calls, grown when a call needs more. */
  room(bytes: number): number {
    if (bytes > this.#scratchBytes) {
      if (this.#scratch) this.sim.blood_free(this.#scratch, this.#scratchBytes, 16);
      this.#scratchBytes = Math.ceil(bytes * 1.25 / 16) * 16;
      this.#scratch = this.sim.blood_alloc(this.#scratchBytes, 16) >>> 0;
      if (this.#scratch === 0) throw new Error("The simulation ran out of memory");
    }
    return this.#scratch;
  }

  words(words: ArrayLike<number>): number {
    const at = this.room(words.length * 4);
    new Int32Array(this.sim.memory.buffer, at, words.length).set(words);
    return at;
  }

  /** A copy of what a call wrote, safe to keep or transfer. */
  read(at: number, count: number): Int32Array<ArrayBuffer> { return new Int32Array(this.sim.memory.buffer, at, count).slice() as Int32Array<ArrayBuffer>; }
}
