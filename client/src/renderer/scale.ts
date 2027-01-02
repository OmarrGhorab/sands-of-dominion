/** Scene space is metres, +X east, +Y up, +Z south, with the map's north-west corner at the origin. */
export const TILE = 2;
export const METRES_PER_UNIT = TILE / 1024;
/** Tile heights count quarter tiles. */
export const HEIGHT_STEP = TILE / 4;

/** Small animals are modelled two or three times as large as they are, for the sake of thin legs and feathers. */
export const ANIMAL_SIZES: Readonly<Record<string, number>> = { goat: 0.5, gazelle: 0.5, sheep: 0.5, dog: 0.5, hen: 0.4, rooster: 0.43, dove: 0.27, crow: 0.4 };

/** Turn about +Y that points a model's front (+Z) along a simulation facing (0 is +x, 64 is +y). */
export const yawOfFacing = (facing: number): number => Math.PI / 2 - (facing / 256) * Math.PI * 2;
/** Quarter turns run clockwise seen from above, starting with the front to the south. */
export const yawOfRotation = (rotation: number): number => (-rotation * Math.PI) / 2;

/** Stable pseudo-random number in 0..1 for a tile or id, so scenery never changes between views. */
export function hash(a: number, b = 0): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
