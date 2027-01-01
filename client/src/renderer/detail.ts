import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from "three/webgpu";

/**
 * Tileable surface detail painted at start-up, one layer per material family. Textures rather than shader noise, because
 * mipmaps keep them calm when the camera is far away. Red: brightness, green: warm or cool shift, blue and alpha: normal.
 */
export const Layer = {
  stone: 0, plaster: 1, wood: 2, thatch: 3, tile: 4, metal: 5, cloth: 6, leaf: 7, bark: 8, sand: 9, dune: 10, grass: 11,
  soil: 12, rock: 13, road: 14, hide: 15, water: 16, cloud: 17, brick: 18,
} as const;
const SIZE = 256;

const lattice = new Float32Array(65536);
{
  let state = 1234567;
  for (let i = 0; i < lattice.length; i++) {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5;
    lattice[i] = ((state ^ (state >>> 13)) >>> 0) / 4294967296;
  }
}
const random = (x: number, y: number, seed: number): number => lattice[(x * 73 + y * 1999 + seed * 5503) & 65535]!;

/** Smooth noise that repeats every `px` by `py` cells. `u` and `v` run from 0 to 1 over the tile. */
function noise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px;
  const y = v * py;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % px) + px) % px;
  const y0 = ((iy % py) + py) % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const a = random(x0, y0, seed) + (random(x1, y0, seed) - random(x0, y0, seed)) * fx;
  const b = random(x0, y1, seed) + (random(x1, y1, seed) - random(x0, y1, seed)) * fx;
  return a + (b - a) * fy;
}

function fbm(u: number, v: number, px: number, py: number, seed: number, octaves = 4): number {
  let sum = 0;
  let scale = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(u, v, px << i, py << i, seed + i) * scale;
    total += scale;
    scale *= 0.5;
  }
  return sum / total;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Cell noise: distance to the nearest and second nearest point, and the nearest cell's random value. */
function cells(u: number, v: number, n: number, seed: number): [near: number, next: number, id: number] {
  const x = u * n;
  const y = v * n;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let near = 9;
  let next = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = (((ix + i) % n) + n) % n;
    const cy = (((iy + j) % n) + n) % n;
    const d = Math.hypot(ix + i + random(cx, cy, seed) - x, iy + j + random(cx, cy, seed + 1) - y);
    if (d < near) { next = near; near = d; id = random(cx, cy, seed + 2); } else if (d < next) next = d;
  }
  return [near, next, id];
}

/** Running courses of blocks with uneven widths. Returns the distance to the joint and a random value per block. */
function courses(u: number, v: number, rows: number, blocks: number, seed: number): [joint: number, id: number] {
  const row = Math.floor(v * rows);
  const shift = random(row, 3, seed) * 0.6 + (row & 1) * 0.5;
  const x = u * blocks + shift;
  const column = Math.floor(x);
  const wrap = (c: number): number => ((c % blocks) + blocks) % blocks;
  const edge = (c: number): number => c + (random(wrap(c), row, seed + 1) - 0.5) * 0.5;
  let left = edge(column);
  let right = edge(column + 1);
  let block = column;
  if (x < left) { right = left; left = edge(column - 1); block--; } else if (x > right) { left = right; right = edge(column + 2); block++; }
  const dx = Math.min(x - left, right - x) / blocks;
  const inRow = v * rows - row;
  const dy = Math.min(inRow, 1 - inRow) / rows;
  return [Math.min(dx, dy), random(wrap(block), row, seed + 2)];
}

/** What a layer paints at a point: relief, brightness and tint, each around 0.5, and how strong the relief is. */
type Painter = (u: number, v: number) => [relief: number, light: number, tint: number];

const PAINTERS: Record<keyof typeof Layer, [strength: number, paint: Painter]> = {
  stone: [5, (u, v) => {
    const [joint, id] = courses(u, v, 8, 5, 11);
    const rough = fbm(u, v, 16, 16, 3);
    const chip = fbm(u, v, 9, 9, 40, 3);
    const face = smooth(0.0015, 0.009 + chip * 0.006, joint);
    const pits = smooth(0.66, 0.8, fbm(u, v, 24, 24, 8, 2));
    return [face * 0.55 + rough * 0.3 - pits * 0.15 + id * 0.12, 0.28 + face * 0.17 + (id - 0.5) * 0.15 + (rough - 0.5) * 0.22 - pits * 0.07, 0.5 + (id - 0.5) * 0.5 + (chip - 0.5) * 0.4];
  }],
  plaster: [2.4, (u, v) => {
    const broad = fbm(u, v, 3, 3, 21);
    const fine = fbm(u, v, 30, 30, 25, 3);
    const [near, next] = cells(u, v, 5, 31);
    const crack = (1 - smooth(0, 0.03, next - near)) * smooth(0.5, 0.64, fbm(u, v, 4, 4, 36, 2));
    const straw = smooth(0.76, 0.86, noise(u + v * 0.3, v, 24, 110, 27));
    return [broad * 0.5 + fine * 0.4 - crack * 0.5, 0.5 + (broad - 0.5) * 0.34 + (fine - 0.5) * 0.16 - crack * 0.16 + straw * 0.05, 0.5 + (fbm(u, v, 2, 2, 44, 2) - 0.5) * 0.8];
  }],
  wood: [3.5, (u, v) => {
    const planks = 8;
    const plank = Math.floor(u * planks);
    const inPlank = u * planks - plank;
    const id = random(plank, 0, 61);
    const gap = smooth(0, 0.07, Math.min(inPlank, 1 - inPlank));
    const grain = fbm(u + noise(u, v, 4, 3, 66) * 0.02, v + id, 64, 3, 62, 3);
    const knot = smooth(0.14, 0.02, cells(u, v, 4, 67)[0]);
    return [gap * 0.6 + grain * 0.4, 0.28 + gap * 0.2 + (id - 0.5) * 0.18 + (grain - 0.5) * 0.4 - knot * 0.14, 0.5 + (id - 0.5) * 0.5];
  }],
  thatch: [4.5, (u, v) => {
    const row = v * 6;
    const layer = row - Math.floor(row);
    const straw = fbm(u + Math.floor(row) * 0.37, v, 90, 7, 71, 2);
    const clump = fbm(u, v, 12, 6, 75, 2);
    return [straw * 0.6 + (1 - layer) * 0.4, 0.34 + (straw - 0.5) * 0.5 + (1 - layer) * 0.16 + (clump - 0.5) * 0.25, 0.5 + (clump - 0.5) * 0.8];
  }],
  tile: [5, (u, v) => {
    const rows = 10;
    const row = Math.floor(v * rows);
    const inRow = v * rows - row;
    const x = u * 12;
    const column = Math.floor(x);
    const arch = Math.sin((x - column) * Math.PI);
    const id = random(column % 12, row, 81);
    return [arch * 0.7 + (1 - inRow) * 0.3, 0.3 + arch * 0.14 + (1 - smooth(0, 0.16, inRow)) * -0.14 + (id - 0.5) * 0.18 + fbm(u, v, 10, 10, 84, 3) * 0.14, 0.5 + (id - 0.5) * 0.7];
  }],
  metal: [1.5, (u, v) => {
    const dent = fbm(u, v, 7, 7, 91, 3);
    const scratch = noise(u, v, 128, 6, 94);
    return [dent, 0.5 + (dent - 0.5) * 0.3 + (scratch - 0.5) * 0.12, 0.5 + (fbm(u, v, 5, 5, 97, 3) - 0.5)];
  }],
  cloth: [1.6, (u, v) => {
    const fold = fbm(u, v, 9, 2, 101, 2);
    const weave = (Math.sin(u * Math.PI * 128) + Math.sin(v * Math.PI * 128)) * 0.25 + 0.5;
    return [fold * 0.8 + weave * 0.15, 0.5 + (fold - 0.5) * 0.42 + (weave - 0.5) * 0.07, 0.5 + (noise(u, v, 4, 4, 105) - 0.5) * 0.3];
  }],
  leaf: [3, (u, v) => {
    const [near, , id] = cells(u, v, 14, 111);
    const broad = fbm(u, v, 4, 4, 115, 2);
    return [1 - near, 0.5 + (id - 0.5) * 0.36 - near * 0.16 + (broad - 0.5) * 0.3, 0.5 + (broad - 0.5) * 0.9 + (id - 0.5) * 0.3];
  }],
  bark: [5, (u, v) => {
    const ring = v * 16 + noise(u, v, 8, 8, 121) * 0.7;
    const scale = Math.abs(ring - Math.floor(ring) - 0.5) * 2;
    const grain = fbm(u, v, 30, 8, 125, 3);
    return [scale * 0.6 + grain * 0.4, 0.3 + scale * 0.18 + grain * 0.24, 0.5 + (grain - 0.5) * 0.5];
  }],
  sand: [2.6, (u, v) => {
    const warp = fbm(u, v, 3, 3, 131, 3);
    const ripple = Math.sin((v * 26 + u * 4 + warp * 5) * Math.PI * 2) * 0.5 + 0.5;
    const calm = smooth(0.35, 0.68, fbm(u, v, 3, 3, 137, 3));
    const grain = fbm(u, v, 48, 48, 135, 2);
    const pebble = smooth(0.16, 0.05, cells(u, v, 22, 139)[0]) * smooth(0.6, 0.72, noise(u, v, 7, 7, 143));
    return [ripple * 0.35 * calm + grain * 0.16 + pebble * 0.6, 0.5 + (ripple - 0.5) * 0.06 * calm + (grain - 0.5) * 0.09 - pebble * 0.12 + (warp - 0.5) * 0.16, 0.5 + (warp - 0.5) * 0.5];
  }],
  dune: [4, (u, v) => {
    const warp = fbm(u, v, 2, 2, 151, 3);
    const phase = v * 12 + u * 2 + warp * 3;
    const saw = phase - Math.floor(phase);
    const ripple = saw < 0.7 ? saw / 0.7 : (1 - saw) / 0.3;
    return [ripple * 0.7 + fbm(u, v, 40, 40, 155, 2) * 0.14, 0.44 + ripple * 0.1 + (warp - 0.5) * 0.1, 0.5 + (warp - 0.5) * 0.4];
  }],
  grass: [4, (u, v) => {
    const blades = fbm(u + noise(u, v, 20, 20, 161) * 0.03, v, 90, 34, 163, 2);
    const clump = fbm(u, v, 9, 9, 165, 3);
    const bare = smooth(0.58, 0.72, fbm(u, v, 6, 6, 167, 3));
    return [blades * 0.5 + clump * 0.5 - bare * 0.3, 0.42 + (blades - 0.5) * 0.46 + (clump - 0.5) * 0.4, 0.5 + (clump - 0.5) * 0.7 + bare * 0.35];
  }],
  soil: [4.5, (u, v) => {
    const furrow = Math.sin(v * Math.PI * 2 * 10 + (noise(u, v, 6, 20, 171) - 0.5) * 1.4) * 0.5 + 0.5;
    const clod = fbm(u, v, 24, 24, 173, 3);
    return [furrow * 0.5 + clod * 0.5, 0.36 + furrow * 0.14 + (clod - 0.5) * 0.36, 0.5 + (clod - 0.5) * 0.5];
  }],
  rock: [7, (u, v) => {
    const warp = noise(u, v, 6, 6, 181) * 0.05;
    const [near, next, id] = cells(u + warp, v + warp, 5, 183);
    const [, , shard] = cells(u - warp, v, 11, 187);
    const crack = 1 - smooth(0, 0.07, next - near);
    const rough = fbm(u, v, 16, 16, 189);
    return [id * 0.45 + shard * 0.22 + rough * 0.35 - crack * 0.3, 0.46 + (id - 0.5) * 0.16 + (shard - 0.5) * 0.14 + (rough - 0.5) * 0.3 - crack * 0.16, 0.5 + (rough - 0.5) * 0.6];
  }],
  road: [3, (u, v) => {
    const [near, , id] = cells(u, v, 18, 191);
    const pebble = smooth(0.34, 0.2, near) * (id > 0.6 ? 1 : 0);
    const dirt = fbm(u, v, 8, 8, 195);
    const grain = fbm(u, v, 50, 50, 199, 2);
    return [dirt * 0.5 + pebble * 0.08 + grain * 0.15, 0.48 + (dirt - 0.5) * 0.34 + pebble * (id - 0.75) * 0.7 + (grain - 0.5) * 0.16, 0.5 + (dirt - 0.5) * 0.6];
  }],
  hide: [1.4, (u, v) => {
    const coat = fbm(u, v, 40, 12, 201, 2);
    const patch = fbm(u, v, 3, 3, 203, 2);
    return [coat, 0.5 + (coat - 0.5) * 0.2 + (patch - 0.5) * 0.24, 0.5 + (patch - 0.5) * 0.4];
  }],
  water: [3, (u, v) => {
    const a = fbm(u + noise(u, v, 4, 4, 211) * 0.08, v, 6, 10, 213, 3);
    const crest = 1 - Math.abs(a * 2 - 1);
    return [crest * crest, smooth(0.72, 1, crest), fbm(u, v, 12, 12, 217, 3)];
  }],
  cloud: [1, (u, v) => [0.5, fbm(u, v, 4, 4, 221, 5), fbm(u, v, 5, 5, 231, 4)]],
  brick: [4, (u, v) => {
    const [joint, id] = courses(u, v, 16, 10, 241);
    const face = smooth(0.001, 0.005, joint);
    const rough = fbm(u, v, 20, 20, 245, 3);
    return [face * 0.6 + rough * 0.25, 0.32 + face * 0.14 + (id - 0.5) * 0.16 + (rough - 0.5) * 0.2, 0.5 + (id - 0.5) * 0.5];
  }],
};

export function createDetail(): DataArrayTexture {
  const layers = Object.keys(Layer) as (keyof typeof Layer)[];
  const data = new Uint8Array(SIZE * SIZE * 4 * layers.length);
  const relief = new Float32Array(SIZE * SIZE);
  for (const key of layers) {
    const base = Layer[key] * SIZE * SIZE * 4;
    const [strength, paint] = PAINTERS[key];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const at = y * SIZE + x;
      const [height, light, tint] = paint(x / SIZE, y / SIZE);
      relief[at] = height * strength;
      data[base + at * 4] = Math.min(1, Math.max(0, light)) * 255;
      data[base + at * 4 + 1] = Math.min(1, Math.max(0, tint)) * 255;
    }
    const mask = SIZE - 1;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const dx = relief[y * SIZE + ((x - 1) & mask)]! - relief[y * SIZE + ((x + 1) & mask)]!;
      const dy = relief[((y - 1) & mask) * SIZE + x]! - relief[((y + 1) & mask) * SIZE + x]!;
      const length = Math.hypot(dx, dy, 1);
      const at = base + (y * SIZE + x) * 4;
      data[at + 2] = (dx / length * 0.5 + 0.5) * 255;
      data[at + 3] = (dy / length * 0.5 + 0.5) * 255;
    }
  }
  const made = new DataArrayTexture(data, SIZE, SIZE, layers.length);
  made.format = RGBAFormat;
  made.type = UnsignedByteType;
  made.wrapS = made.wrapT = RepeatWrapping;
  made.minFilter = LinearMipmapLinearFilter;
  made.magFilter = LinearFilter;
  made.generateMipmaps = true;
  made.anisotropy = 4;
  made.needsUpdate = true;
  return made;
}
