import { edit, Edit } from "../src/game/edit";
import { records, View } from "../src/game/view";
import { UNITS, type UnitKey } from "../src/generated/data";
import { Command, Formation, MapKind, UnitRecord } from "../src/generated/interface";
import { Simulation } from "../src/simulation/module";
import wasm from "../../build/sod.wasm?url";

const TILE = 1024;
/** Each army from its front to its back: who, how many, tiles behind the front, tiles to the side. */
const ARMY: readonly [UnitKey, number, number, number][] = [
  ["spearman", 40, 0, 0], ["swordsman", 30, 4, -5], ["heavy_infantry", 20, 4, 5], ["archer", 20, 8, -5], ["fire_archer", 12, 10, -4], ["crossbowman", 20, 8, 5], ["royal_guard", 8, 11, 0], ["commander", 1, 12, 1], ["standard_bearer", 2, 12, -1],
  ["lancer", 14, 1, -16], ["light_cavalry", 14, 1, 16], ["desert_rider", 10, 5, -16], ["heavy_cavalry", 8, 5, 16],
];

/** One column of everybody who walks, the riders on its sides. */
const PARADE: readonly [UnitKey, number, number, number][] = [
  ["commander", 1, 0, 0], ["standard_bearer", 5, 2, 0], ["royal_guard", 18, 5, 0], ["swordsman", 18, 11, -4], ["shieldman", 18, 11, 4], ["spearman", 18, 17, -4], ["halberdier", 18, 17, 4],
  ["heavy_infantry", 18, 23, -4], ["militia", 18, 23, 4], ["archer", 18, 29, -4], ["longbowman", 18, 29, 4], ["crossbowman", 18, 35, -4], ["fire_archer", 18, 35, 4],
  ["lancer", 12, 8, -14], ["heavy_cavalry", 12, 8, 14], ["light_cavalry", 12, 17, -14], ["mounted_archer", 12, 17, 14], ["desert_rider", 12, 26, -14], ["scout", 12, 26, 14],
];

/** Two armies that meet in the middle of a plain, or one on the march, played by the real simulation. */
export async function battle(parade = false): Promise<{ size: number; view(tick: number): View }> {
  const army = parade ? PARADE : ARMY;
  const owners = parade ? [0] : [0, 1];
  const size = 96;
  const simulation = await Simulation.create(await (await fetch(wasm)).arrayBuffer(), [size, 7, 0, MapKind.plains, 2, 400, 1, 1, 1, 0, 0, 2, 1, 1, 0, 2]);
  const order = (owner: number, words: number[]) => {
    const code = simulation.command(owner, words);
    if (code !== 0) throw new Error(`Refused: ${code}`);
  };
  // Tiles under the two keeps stay as they are.
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) simulation.command(0, edit(Edit.tile, x | (y << 16), 2 << 8));
  for (const owner of owners) for (const [key, count, back, side] of army) {
    order(0, edit(Edit.units, UNITS.findIndex((def) => def.key === key) | (owner << 8) | (count << 16), (owner ? 72 + back : (parade ? 42 : 24) - back) | ((48 + side) << 16)));
  }
  const first = new View(simulation.view(255, true));
  order(0, edit(Edit.play));
  simulation.step(2);
  const everyone = (command: number, goal: (back: number) => number) => {
    for (const owner of owners) for (const [key, , back, side] of army) {
      const ids = [...records(first.units)].filter((at) => UnitRecord.owner(first.words, at) === owner && UNITS[UnitRecord.kind(first.words, at)]!.key === key).map((at) => UnitRecord.id(first.words, at));
      const x = goal(back);
      order(owner, [command, (owner ? size - x : x) * TILE, (48 + side) * TILE, parade ? Formation.square : Formation.line, 0, ids.length, ...ids]);
    }
  };
  // They form their lines first, and then march at each other.
  everyone(Command.move, (back) => (parade ? 44 : 33) - back);
  simulation.step(260);
  if (parade) everyone(Command.move, (back) => 90 - back);
  else everyone(Command.attackMove, (back) => 54 - back);
  let at = 0;
  let whole = true;
  return {
    size,
    view(tick) {
      if (tick > at) { simulation.step(tick - at); at = tick; }
      const view = new View(simulation.view(255, whole));
      whole = false;
      return view;
    },
  };
}
