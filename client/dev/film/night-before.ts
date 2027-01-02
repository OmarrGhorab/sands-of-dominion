import { Sheet } from "../../src/renderer/effects";
import { between, LIGHTS } from "./air";
import { after, assault, awake, breach, camp, FIRES, volley, watch } from "./scenes";
import { drift, ease, type Dresser, type Shot } from "./shot";

const { first, dawn, night } = LIGHTS;
/** The same night, once half the town burns. */
const fire = { ...night, haze: "#33264A", sky: "#46528C", fill: 0.6 };

const campfires = (set: Dresser, _: number, passed: number): void => {
  for (const [x, z] of FIRES) {
    set.flame(x, z, 2.3, 0.15);
    set.prop("rubble_small", x, z, x, 0.55);
    if (set.random() < passed * 0.5) set.puff({ x, y: 1.5, z, vy: 1.6, life: 6, from: 0.5, to: 3.2, sheet: Sheet.smoke, color: [0.5, 0.42, 0.4], alpha: 0.35 });
  }
  torches(set);
};
/** Torches along the walls and at the gate. */
function torches(set: Dresser): void {
  for (const x of [109, 117, 125, 139, 147, 155]) { set.prop("torch", x, 152.2, 0, 1); set.flame(x, 152.5, 1.5, 2.1); }
}
/** Here and there somebody in the army carries a torch. */
function enemyTorches(set: Dresser): void { for (let i = 0; i < 34; i++) set.flame(84 + ((i * 37) % 100), 181 + ((i * 53) % 19), 1.5, 2.9); }
const lamp = (x: number, z: number) => (set: Dresser): void => { set.prop("torch", x, z); set.flame(x, z, 1.5, 2.1); };

/** Trailer three: the last night inside a castle that will be attacked at dawn. */
export const NIGHT_BEFORE: Record<string, Shot> = {
  "night-fires": { seconds: 7, light: night, scene: camp, warm: 2, shadows: 90, lamps: 10, dress: campfires, path: drift(7, [[166, 9, 244], [134, 6, 150], 40], [[160, 12, 238], [133, 6, 150], 40]) },
  "night-granary": { seconds: 3, light: night, scene: awake, warm: 3, shadows: 40, lamps: 5, dress: lamp(119.6, 127.6), path: drift(3, [[127, 2, 129.6], [115.5, 2, 125.5], 32], [[126.4, 2, 130.2], [115.5, 2, 125.5], 32]) },
  "night-baker": { seconds: 3, light: night, scene: awake, warm: 4, shadows: 40, lamps: 5, dress: lamp(95.4, 120.6), path: drift(3, [[100.5, 2, 128], [94, 2, 119.5], 32], [[99.8, 2, 128.2], [94, 2, 119.5], 32]) },
  "night-medic": { seconds: 3, light: night, scene: awake, warm: 4, shadows: 40, lamps: 5, dress: (set, t) => { set.light(123.9 + 1.5 * (t + 4), 145.9, 1.3, 4); set.light(126, 139, 3, 14); }, path: drift(3, [[138.6, 1.9, 146.9], [127, 1.7, 143.8], 30], [[138.4, 1.9, 146.6], [128, 1.7, 143.9], 30]), focus: { distance: 11, range: 16, blur: 1 } },
  "night-commander": { seconds: 6, light: night, scene: () => watch({ commander: true }), warm: 3, shadows: 40, lamps: 10, dress: campfires, path: drift(6, [[107, 7, 146.6], [117, 5.2, 151], 32], [[108.2, 6.9, 146.8], [117, 5.2, 151], 32]) },
  "night-line": { seconds: 5, light: { ...night, turn: 140, height: 30, strength: 0.8 }, scene: () => watch({ lit: (x) => 0.5 + Math.abs(x - 58) * 0.19 }), shadows: 50, lamps: 10, path: drift(5, [[112, 2.2, 168], [122, 5.5, 151], 30], [[117, 2.2, 174], [128, 5.8, 151], 40]) },
  "night-hold": { seconds: 3, light: night, scene: () => watch({ lit: () => -1, host: true }), warm: 1, shadows: 70, lamps: 10, dress: enemyTorches, path: drift(3, [[121, 7.6, 145.6], [126, 3.6, 190], 36], [[121, 7.6, 146], [126, 3.6, 190], 36]) },
  "night-release": { seconds: 3, light: night, scene: () => watch({ lit: () => -1, loose: 0.5, host: true }), warm: 0.1, shadows: 60, lamps: 10, path: drift(3, [[137, 1.6, 186], [129, 9, 150], 46], [[137, 1.6, 187], [129, 11, 152], 46]) },
  "night-rain": { seconds: 3.4, light: fire, scene: () => volley({ first: 0.1, ranks: 6, wide: 46, every: 1 }), warm: 1.6, shadows: 60, lamps: 10, shake: 0.4, path: drift(3.4, [[130.6, 2, 124], [132, 9, 150], 52], [[130.8, 2, 125], [132, 8, 150], 52]) },
  "night-ram": { seconds: 2.5, light: fire, scene: assault, warm: 18, shadows: 50, shake: 1, lamps: 10, path: drift(2.5, [[136.4, 2.2, 154], [129, 2.2, 157.4], 40], [[135.8, 2.1, 154], [129, 2.2, 157], 38]) },
  "night-breach": { seconds: 3.6, light: fire, scene: breach, shadows: 50, shake: 1, lamps: 6, dress: torches, path: drift(3.6, [[135, 2, 167], [144, 3.4, 151], 36], [[135.5, 2, 166], [144, 3.2, 151], 36]) },
  "night-melee": { seconds: 3, light: fire, scene: assault, warm: 14, shadows: 50, shake: 0.8, lamps: 10, path: drift(3, [[138.2, 7.4, 150.6], [144, 1, 146], 46], [[138.4, 7, 150.8], [144, 1, 145.6], 44]) },
  "night-shields": { seconds: 3, light: fire, scene: assault, warm: 16, shadows: 50, shake: 1, lamps: 10, path: drift(3, [[146.4, 2.5, 137.6], [140, 1.8, 146], 38], [[145.6, 2.4, 138.4], [139.6, 1.8, 146], 38]) },
  "night-dawn": { seconds: 4, light: (t) => between({ ...first, turn: 78, strength: 2.4 }, { ...dawn, turn: 78, height: 7 }, ease(t / 5)), scene: after, warm: 4, shadows: 40, path: drift(4, [[139, 2.2, 161], [143.6, 4.7, 150.8], 27], [[139.9, 2.3, 160.4], [143.6, 5, 150.8], 27]) },
};
