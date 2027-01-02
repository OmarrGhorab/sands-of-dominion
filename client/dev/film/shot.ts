import type { View } from "../../src/game/view";
import type { Puff } from "../../src/renderer/effects";
import type { Light } from "./air";
import type { Pose } from "./rig";

export interface Scene { readonly size: number; view(tick: number): View }

/** Puts things on the set that the game does not know, newly in every frame. Places are metres, heights above the ground. */
export interface Dresser {
  flame(x: number, z: number, size: number, height?: number): void;
  /** Light without a flame, for lamps that somebody carries. */
  light(x: number, z: number, height: number, power: number): void;
  prop(model: string, x: number, z: number, yaw?: number, scale?: number): void;
  puff(puff: Puff): void;
  height(x: number, z: number): number;
  random(): number;
}
interface Focus { distance: number; range: number; blur: number }

export interface Shot {
  seconds: number;
  light: Light | ((seconds: number) => Light);
  scene(): Scene | Promise<Scene>;
  path(seconds: number): Pose;
  /** Seconds the world runs before the first frame. */
  warm?: number;
  speed?: number;
  shadows?: number;
  shake?: number;
  /** How many fires light their surroundings. */
  lamps?: number;
  focus?: Focus | ((seconds: number) => Focus);
  /** `seconds` counts from the first frame and is negative before, `passed` is the time since the last one. */
  dress?(set: Dresser, seconds: number, passed: number): void;
}

type Spot = readonly [x: number, y: number, z: number];
type Key = readonly [at: number, eye: Spot, look: Spot, fov: number];
export const ease = (t: number): number => { const s = Math.min(1, Math.max(0, t)); return s * s * (3 - 2 * s); };

/** Glides through keys: slow at both ends, never a corner. */
export function glide(...keys: readonly Key[]): (seconds: number) => Pose {
  return (seconds) => {
    const at = Math.max(0, keys.findIndex((_, i) => i + 1 === keys.length || seconds < keys[i + 1]![0]));
    const a = keys[at]!;
    const b = keys[at + 1] ?? a;
    const t = b === a ? 0 : ease((seconds - a[0]) / (b[0] - a[0]));
    const between = (p: Spot, q: Spot) => p.map((v, i) => v + (q[i]! - v) * t) as unknown as [number, number, number];
    return { eye: between(a[1], b[1]), look: between(a[2], b[2]), fov: a[3] + (b[3] - a[3]) * t };
  };
}

/** The even middle of a glide: a move that is under way when the cut comes and has not ended at the next. */
export const drift = (seconds: number, from: readonly [Spot, Spot, number], to: readonly [Spot, Spot, number]): ((seconds: number) => Pose) => (t) => {
  const s = t / seconds;
  const between = (p: Spot, q: Spot) => p.map((v, i) => v + (q[i]! - v) * s) as unknown as [number, number, number];
  return { eye: between(from[0], to[0]), look: between(from[1], to[1]), fov: from[2] + (to[2] - from[2]) * s };
};
