import type { View } from "../../src/game/view";
import { battle } from "../battle";
import { Fixture } from "../fixture";
import type { LIGHTS } from "./air";
import type { Pose } from "./rig";

export interface Shot {
  seconds: number;
  light: keyof typeof LIGHTS;
  scene(): Promise<{ size: number; view(tick: number): View }>;
  path(seconds: number): Pose;
  /** Seconds the world runs before the first frame. */
  warm?: number;
  speed?: number;
  shadows?: number;
  /** Where the sun stands, when not where the light has it. */
  turn?: number;
  focus?: { distance: number; range: number; blur: number };
}

type Key = readonly [at: number, eye: readonly [number, number, number], look: readonly [number, number, number], fov: number];
const ease = (t: number): number => t * t * (3 - 2 * t);
/** Glides through keys: slow at both ends, never a corner. */
function glide(...keys: readonly Key[]): (seconds: number) => Pose {
  return (seconds) => {
    const at = Math.max(0, keys.findIndex((_, i) => i + 1 === keys.length || seconds < keys[i + 1]![0]));
    const a = keys[at]!;
    const b = keys[at + 1] ?? a;
    const t = b === a ? 0 : ease(Math.min(1, (seconds - a[0]) / (b[0] - a[0])));
    const between = (p: readonly [number, number, number], q: readonly [number, number, number]) => p.map((v, i) => v + (q[i]! - v) * t) as unknown as [number, number, number];
    return { eye: between(a[1], b[1]), look: between(a[2], b[2]), fov: a[3] + (b[3] - a[3]) * t };
  };
}
const settlement = async (scenario: "settlement" | "siege") => new Fixture(scenario);

export const SHOTS: Record<string, Shot> = {
  castle: { seconds: 4, light: "dawn", scene: () => settlement("settlement"), shadows: 110, path: glide([-1, [154, 5, 200], [128, 12, 140], 32], [5, [138, 17, 192], [128, 9, 130], 32]) },
  march: { seconds: 4, light: "dawn", turn: 62, scene: () => battle(true), warm: 6, shadows: 50, path: (t) => ({ eye: [121 + 2.45 * t, 1.2, 98.6 - 0.15 * t], look: [104.5 + 2.45 * t, 2.1, 95.9], fov: 17 }), focus: { distance: 15, range: 14, blur: 1 } },
  clash: { seconds: 4, light: "dusk", scene: () => battle(), warm: 11, shadows: 50, path: glide([-1, [90, 3.4, 124], [95, 1.6, 96], 26], [5, [96, 2.6, 119], [95, 1.6, 96], 26]), focus: { distance: 24, range: 16, blur: 1 } },
  siege: { seconds: 4, light: "dusk", scene: () => settlement("siege"), warm: 3, shadows: 80, path: glide([-1, [128, 3.4, 176], [128, 6, 140], 42], [5, [134, 5.5, 170], [130, 7, 140], 42]) },
};
