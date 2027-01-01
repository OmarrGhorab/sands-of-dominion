import type { Particles } from "./effects";
import { Sheet } from "./effects";

/** Recipes for puffs. Colors are linear. */
const jitter = (amount: number): number => (Math.random() - 0.5) * 2 * amount;
type Rgb = readonly [number, number, number];
const SAND: Rgb = [0.72, 0.47, 0.24];
const SMOKE: Rgb = [0.58, 0.47, 0.36];
const SOOT: Rgb = [0.07, 0.06, 0.055];
const FLAME: Rgb = [1, 1, 1];
const ROCK_DUST: Rgb = [0.62, 0.42, 0.24];

export function smokeAt(particles: Particles, x: number, y: number, z: number, amount: number): void {
  particles.emit({ x: x + jitter(0.08), y, z: z + jitter(0.08), vx: jitter(0.15), vy: 1.9, vz: jitter(0.15), life: 4.6, from: 0.7, to: 3.4, sheet: Sheet.smoke, color: SMOKE, alpha: 0.42 * amount });
}

export function fireAt(particles: Particles, x: number, y: number, z: number, heat: number, tiles: number): void {
  const spread = tiles * 0.5;
  const size = (1.8 + heat * 2.6) * (0.8 + Math.random() * 0.5);
  const at = { x: x + jitter(spread), y: y - 0.3, z: z + jitter(spread) };
  particles.emit({ ...at, life: 0.9 + Math.random() * 0.5, from: size, to: size * 1.15, sheet: Sheet.fire, color: FLAME, alpha: 0.95 });
  if (Math.random() < 0.7) particles.emit({ ...at, y: at.y + size * 0.5, vy: 2.9, vx: jitter(0.3), vz: jitter(0.3), life: 4.5, from: 1.4, to: 5, sheet: Sheet.smoke, color: SOOT, alpha: 0.55 * heat + 0.2 });
}

export function lampAt(particles: Particles, x: number, y: number, z: number): void {
  particles.emit({ x, y: y - 0.1, z, life: 0.7, from: 0.9, to: 0.8, sheet: Sheet.fire, color: FLAME, alpha: 0.85 });
}

/** The cloud around a falling building or a landing boulder. */
export function dustRing(particles: Particles, x: number, y: number, z: number, radius: number, share: number): void {
  const count = Math.ceil((10 + radius * 9) * share);
  for (let i = 0; i < count; i++) {
    const turn = (i / count) * Math.PI * 2 + jitter(0.3);
    const out = radius * (0.3 + Math.random() * 0.8);
    particles.emit({
      x: x + Math.cos(turn) * out, y: y + 0.2 + Math.random() * radius * 0.7, z: z + Math.sin(turn) * out,
      vx: Math.cos(turn) * 2.6, vy: 0.9 + Math.random() * 1.6, vz: Math.sin(turn) * 2.6,
      life: 1.8 + Math.random() * 2, from: 0.9, to: 2.4 + Math.random() * 1.8, sheet: i % 3 ? Sheet.dust : Sheet.smoke, color: ROCK_DUST, alpha: 0.72,
    });
  }
}

export function footDust(particles: Particles, x: number, y: number, z: number, strength: number): void {
  particles.emit({ x: x + jitter(0.2), y: y + 0.03, z: z + jitter(0.2), vx: jitter(0.4), vy: 0.35, vz: jitter(0.4), life: 0.8 + strength * 0.7, from: 0.15, to: 0.5 + strength * 0.9, sheet: Sheet.smoke, color: SAND, alpha: 0.13 + strength * 0.2 });
}

export function splash(particles: Particles, x: number, y: number, z: number, strength: number): void {
  for (let i = 0; i < 3 + strength * 5; i++) particles.emit({ x: x + jitter(0.3), y, z: z + jitter(0.3), vx: jitter(1), vy: 2 + Math.random() * 2, vz: jitter(1), life: 0.7, from: 0.1, to: 0.5 + strength * 0.6, sheet: Sheet.smoke, color: [0.75, 0.9, 0.9], alpha: 0.5 });
}

export function trail(particles: Particles, x: number, y: number, z: number, burning: boolean): void {
  if (burning) particles.emit({ x, y, z, vy: 0.3, life: 0.9, from: 0.15, to: 0.6, sheet: Sheet.smoke, color: SOOT, alpha: 0.3 });
  else particles.emit({ x, y, z, life: 0.9, from: 0.3, to: 0.9, sheet: Sheet.smoke, color: ROCK_DUST, alpha: 0.28 });
}

export function gust(particles: Particles, x: number, y: number, z: number): void {
  particles.emit({ x, y: y + 1 + Math.random() * 4, z, vx: 9 + Math.random() * 7, vy: jitter(0.6), vz: 4 + jitter(1.5), life: 2.6, from: 3, to: 9, sheet: Sheet.smoke, color: SAND, alpha: 0.2 });
}
