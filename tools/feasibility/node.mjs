import { readFile } from "node:fs/promises";
import { runScenario } from "./sim.mjs";
const { positions, ...report } = await runScenario(await readFile(new URL("../../build/sod.wasm", import.meta.url)));
console.log(JSON.stringify({ host: `node ${process.version}`, first: [...positions.slice(0, 4)], ...report }));
