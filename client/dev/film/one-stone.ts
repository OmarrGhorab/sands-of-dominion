import { Sheet } from "../../src/renderer/effects";
import { battle as field } from "../battle";
import { between, LIGHTS } from "./air";
import { after, assault, battery, breach, drill, firstStone, firstWall, guards, horizon, host, rising, sally, town, trade, volley } from "./scenes";
import { drift, ease, type Dresser, type Shot } from "./shot";

const { first, dawn, morning, noon, late, dusk, battle, ember } = LIGHTS;

/** Trailer one: a castle from its first stone to the morning after its siege, in one day of light. */
export const ONE_STONE: Record<string, Shot> = {
  "stone-carry": { seconds: 6, light: { ...first, turn: 184 }, scene: firstStone, warm: 4, path: drift(6, [[101, 1.4, 91.5], [76, 1.9, 93], 15], [[101, 1.4, 87], [76, 1.9, 88], 15]), focus: { distance: 21, range: 26, blur: 1 } },
  "stone-wall": { seconds: 4, light: { ...between(first, dawn, 0.7), turn: 122 }, scene: firstWall, warm: 1.5, path: drift(4, [[92, 1.3, 92], [80, 1.5, 81], 30], [[90, 1.5, 92.5], [81, 1.7, 81], 30]), focus: { distance: 15, range: 14, blur: 1 } },
  "stone-rise": {
    seconds: 9.5, scene: () => rising(9), shadows: 90,
    light: (t) => (t < 4 ? between(dawn, morning, ease(t / 4)) : between(morning, { ...noon, turn: 110 }, ease((t - 4) / 5.5))),
    path: (t) => { const turn = 2.25 - t * 0.085; const away = 56 + ease(t / 9.5) * 18; return { eye: [131 + Math.cos(turn) * away, 7 + ease(t / 9.5) * 15, 124 + Math.sin(turn) * away], look: [131, 7, 122], fov: 40 }; },
  },
  "stone-wheat": { seconds: 3, light: { ...morning, turn: 200 }, scene: town, warm: 6, path: drift(3, [[86, 2.2, 122], [70, 2.6, 104], 26], [[84.5, 2.2, 122.5], [70, 2.6, 104], 26]), focus: { distance: 18, range: 20, blur: 1 } },
  "stone-market": { seconds: 3, light: { ...morning, turn: 100 }, scene: town, warm: 8, path: drift(3, [[134.6, 3, 146], [143, 2.2, 134], 34], [[136, 2.9, 146.5], [143, 2.2, 134], 34]), focus: { distance: 16, range: 26, blur: 1 } },
  "stone-caravan": { seconds: 3, light: late, scene: trade, warm: 8, path: drift(3, [[137, 1.5, 174], [131, 4.2, 152], 34], [[136, 1.7, 173], [131, 4.2, 152], 34]) },
  "stone-drill": { seconds: 3, light: late, scene: drill, warm: 4, path: drift(3, [[136, 1.9, 169], [150, 2, 159.5], 24], [[138, 1.9, 169], [152, 2, 159.5], 24]), focus: { distance: 16, range: 16, blur: 1 } },
  "stone-archers": { seconds: 3, light: late, scene: guards, warm: 4, path: drift(3, [[110.5, 3, 159], [119, 6, 151], 30], [[111.5, 3, 159.5], [120, 6, 151], 30]) },
  "stone-still": {
    seconds: 5, light: { ...between(late, dusk, 0.6), turn: 74 }, scene: horizon, warm: 2, shadows: 70,
    path: drift(5, [[115.2, 6.5, 145.6], [119, 5.2, 190], 27], [[115.5, 6.5, 146.2], [119, 5.4, 190], 26]),
    dress: (set, _, passed) => { if (set.random() < passed * 30) set.puff({ x: 60 + set.random() * 160, y: 1, z: 232 + set.random() * 14, vy: 1.2, life: 6, from: 3, to: 11, sheet: Sheet.smoke, color: [0.72, 0.47, 0.24], alpha: 0.3 }); },
  },
  "stone-host": { seconds: 4, light: { ...dusk, height: 12, turn: 62 }, scene: () => host(1), warm: 5, shadows: 50, path: (t) => ({ eye: [119 + 2.45 * t, 1.1, 98.6 - 0.15 * t], look: [102.5 + 2.45 * t, 2.2, 95.9], fov: 17 }), focus: { distance: 15, range: 14, blur: 1 } },
  "stone-battery": { seconds: 4, light: battle, scene: battery, warm: 1, shadows: 70, path: drift(4, [[108, 2.2, 206], [134, 9, 160], 40], [[110, 2.4, 205], [134, 9, 160], 40]), lamps: 2 },
  "stone-volley": { seconds: 4, light: ember, scene: volley, shadows: 60, path: drift(4, [[121, 1.9, 205], [134, 9, 150], 42], [[122, 2.2, 203], [134, 13, 150], 42]), lamps: 8 },
  "stone-breach": { seconds: 3.6, light: battle, scene: breach, shadows: 50, shake: 1, path: drift(3.6, [[135, 2, 167], [144, 3.4, 151], 36], [[135.5, 2, 166], [144, 3.2, 151], 36]), lamps: 2 },
  "stone-ram": { seconds: 3, light: battle, scene: assault, warm: 18, shadows: 50, shake: 0.8, path: drift(3, [[136.4, 2.2, 154], [129, 2.2, 157.4], 40], [[136, 2.1, 154], [129, 2.2, 157], 38]), lamps: 6 },
  "stone-melee": { seconds: 3, light: battle, scene: assault, warm: 15, shadows: 50, shake: 1, path: drift(3, [[146.4, 2.5, 137.6], [140, 1.8, 146], 38], [[145.6, 2.4, 138.4], [139.6, 1.8, 146], 38]), focus: { distance: 9, range: 22, blur: 1 }, lamps: 6 },
  "stone-sally": { seconds: 4, light: battle, scene: sally, warm: 3, shadows: 60, shake: 0.5, path: drift(4, [[138, 1.1, 180], [131, 3.6, 152], 26], [[138.5, 1.1, 181], [131, 2.8, 158], 28]) },
  "stone-crash": { seconds: 3, light: battle, scene: sally, warm: 8.5, shadows: 50, shake: 1, path: drift(3, [[148, 2, 180], [132, 1.8, 176], 26], [[147, 2, 181], [132, 1.8, 178], 26]) },
  "stone-wide": { seconds: 4, light: battle, scene: assault, warm: 24, shadows: 80, path: drift(4, [[170, 15, 192], [136, 4, 152], 38], [[166, 17, 194], [136, 4, 152], 38]), lamps: 8 },
  "stone-clash": { seconds: 3, light: { ...battle, turn: 150 }, scene: () => field(), warm: 11, shadows: 50, shake: 0.6, path: drift(3, [[91, 2.6, 122], [95, 1.6, 96], 25], [[93.5, 2.4, 120.5], [95, 1.6, 96], 25]), focus: { distance: 24, range: 18, blur: 1 } },
  "stone-after": {
    seconds: 7, light: (t) => between({ ...first, turn: 82, strength: 2.4 }, { ...dawn, turn: 82, height: 8 }, ease(t / 7)), scene: after, warm: 3, shadows: 60,
    path: drift(7, [[133.5, 1.5, 172], [140, 4.6, 150], 34], [[136, 1.5, 169], [141.5, 4.9, 150], 32]), dress: smoulder,
  },
  "stone-title": { seconds: 11, light: { ...dawn, turn: 158 }, scene: town, warm: 5, shadows: 110, path: drift(11, [[153, 9.5, 205], [128, 19, 140], 34], [[144, 14, 200], [128, 19, 134], 34]) },
};

/** What burned in the night still smokes. */
function smoulder(set: Dresser, _: number, passed: number): void {
  for (const [x, z] of [[120, 132], [147, 126], [128, 118], [155, 138], [140, 149]] as const) if (set.random() < passed * 5) set.puff({ x: x + set.random() * 2, y: 3, z, vy: 2.4, vx: 0.3, life: 7, from: 1.4, to: 7, sheet: Sheet.smoke, color: [0.16, 0.14, 0.14], alpha: 0.5 });
}
