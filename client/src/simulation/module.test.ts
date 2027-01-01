import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { Simulation } from "./module";

const wasm = await readFile(new URL("../../../build/sod.wasm", import.meta.url));

test("matches the pinned cross-host checksums", async () => {
  const expected = JSON.parse(await readFile(new URL("../../../engine/tests/checksums.json", import.meta.url), "utf8")) as {
    seed: number; units: number; tiles: number; checksums: Record<string, string>;
  };
  const simulation = await Simulation.load(wasm, BigInt(expected.seed), expected.units, expected.tiles);
  let tick = 0;
  for (const [at, checksum] of Object.entries(expected.checksums)) {
    simulation.step(Number(at) - tick);
    tick = Number(at);
    expect(simulation.checksum(), `tick ${at}`).toBe(checksum);
  }
  expect(simulation.positions()).toHaveLength(expected.units * 2);
});
