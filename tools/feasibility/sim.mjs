// Shared by Node and the browser: run the movement scenario and report checksums and timings.
export async function runScenario(bytes, { seed = 7n, units = 3000, tiles = 128, checkpoints = [1, 100, 500, 1000] } = {}) {
  const module = await WebAssembly.compile(bytes);
  const { exports: sim } = await WebAssembly.instantiate(module, {});
  sim.__wasm_call_ctors?.();
  const world = sim.sod_world_new(seed, units, tiles);
  if (world === 0n) throw new Error("world was not created");
  const checksums = {};
  const ticks = [];
  for (let t = 1; t <= checkpoints.at(-1); t++) {
    const at = performance.now();
    sim.sod_world_step(world, 1);
    ticks.push(performance.now() - at);
    if (checkpoints.includes(t)) checksums[t] = BigInt.asUintN(64, sim.sod_world_checksum(world)).toString(16);
  }
  const out = sim.blood_alloc(units * 8, 16) >>> 0;
  const count = sim.sod_world_snapshot(world, out, units * 2);
  const positions = new Int32Array(sim.memory.buffer, out, count * 2).slice();
  ticks.sort((a, b) => a - b);
  return {
    abi: sim.sod_abi_version(), imports: WebAssembly.Module.imports(module).length, units, tiles, checksums,
    tickMs: { median: +ticks[ticks.length >> 1].toFixed(3), p99: +ticks[Math.floor(ticks.length * 0.99)].toFixed(3), max: +ticks.at(-1).toFixed(3) },
    memoryBytes: sim.memory.buffer.byteLength, positions,
  };
}
