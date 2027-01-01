/** Typed access to the Blood simulation module. Must match `engine/src/wasm/exports.blood`. */
export const ABI_VERSION = 1;

interface Exports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?(): void;
  blood_alloc(bytes: number, align: number): number;
  sod_abi_version(): number;
  sod_world_new(seed: bigint, units: number, tiles: number): bigint;
  sod_world_step(world: bigint, ticks: number): number;
  sod_world_checksum(world: bigint): bigint;
  sod_world_snapshot(world: bigint, out: number, length: number): number;
}

export class Simulation {
  readonly #sim: Exports;
  readonly #world: bigint;
  readonly #snapshot: number;
  readonly #units: number;

  private constructor(sim: Exports, seed: bigint, units: number, tiles: number) {
    sim.__wasm_call_ctors?.();
    const abi = sim.sod_abi_version();
    if (abi !== ABI_VERSION) throw new Error(`Simulation ABI ${abi}, client expects ${ABI_VERSION}`);
    this.#sim = sim;
    this.#units = units;
    this.#world = sim.sod_world_new(seed, units, tiles);
    this.#snapshot = sim.blood_alloc(units * 8, 16) >>> 0;
    if (this.#world === 0n || this.#snapshot === 0) throw new Error("The simulation ran out of memory");
  }

  static async load(source: BufferSource, seed: bigint, units: number, tiles: number): Promise<Simulation> {
    const { instance } = await WebAssembly.instantiate(source, {});
    return new Simulation(instance.exports as unknown as Exports, seed, units, tiles);
  }

  step(ticks = 1): void {
    if (this.#sim.sod_world_step(this.#world, ticks) !== 1) throw new Error("The simulation world is gone");
  }

  checksum(): string {
    return BigInt.asUintN(64, this.#sim.sod_world_checksum(this.#world)).toString(16);
  }

  /** x, y pairs in simulation units (1024 per tile), copied out of WebAssembly memory. */
  positions(): Int32Array<ArrayBuffer> {
    const count = this.#sim.sod_world_snapshot(this.#world, this.#snapshot, this.#units * 2);
    return new Int32Array(this.#sim.memory.buffer, this.#snapshot, count * 2).slice() as Int32Array<ArrayBuffer>;
  }
}
