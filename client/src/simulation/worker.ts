import { Simulation } from "./module";
import wasmUrl from "../../../build/sod.wasm?url";

const TICK_MS = 50;

export interface Snapshot {
  tick: number;
  tickMs: number;
  positions: Int32Array<ArrayBuffer>;
}

const bytes = await (await fetch(wasmUrl)).arrayBuffer();
const simulation = await Simulation.load(bytes, 7n, 3000, 128);
let tick = 0;
let due = performance.now();

function publish(tickMs: number): void {
  const positions = simulation.positions();
  postMessage({ tick, tickMs, positions } satisfies Snapshot, { transfer: [positions.buffer] });
}

function pump(): void {
  const now = performance.now();
  // A suspended tab must not come back to a burst of old ticks.
  if (now - due > 500) due = now;
  while (due <= now) {
    const at = performance.now();
    simulation.step();
    tick++;
    due += TICK_MS;
    publish(performance.now() - at);
  }
  setTimeout(pump, Math.max(0, due - performance.now()));
}

publish(0);
pump();
