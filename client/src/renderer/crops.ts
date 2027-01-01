import { BufferAttribute, BufferGeometry } from "three/webgpu";
import { ModelBuilder, type Model } from "./model";
import { hash } from "./scale";

/** One tile of standing wheat in rows: tapered blades with heavy ears, tall enough to hide a walking path. */
export function cropShape(): Model {
  const positions: number[] = [];
  const indices: number[] = [];
  const rows = 6;
  const perRow = 7;
  for (let r = 0; r < rows; r++) for (let i = 0; i < perRow; i++) {
    const seed = hash(r, i);
    const x = ((i + 0.5 + (seed - 0.5) * 0.7) / perRow) * 2 - 1;
    const z = ((r + 0.5 + (hash(i, r) - 0.5) * 0.35) / rows) * 2 - 1;
    const height = 0.95 + seed * 0.35;
    const lean = (seed - 0.5) * 0.35;
    for (const turn of [seed * 3, seed * 3 + 1.57]) {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const base = positions.length / 3;
      for (const [w, y] of [[0.05, 0], [0.13, 0.62], [0.1, 0.9]] as const) {
        const shift = lean * y * y;
        positions.push(x - c * w + shift, y * height, z - s * w, x + c * w + shift, y * height, z + s * w);
      }
      positions.push(x + lean * 1.25, height * 1.06, z);
      for (const side of [[0, 1, 2], [1, 3, 2], [2, 3, 4], [3, 5, 4], [4, 5, 6]]) {
        indices.push(...side.map((k) => base + k), ...[...side].reverse().map((k) => base + k));
      }
    }
  }
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(positions), 3);
  geometry.setAttribute("position", position);
  // Normals point mostly up, so that a field shades as one soft surface.
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < normals.length; i += 3) normals.set([(hash(i) - 0.5) * 0.8, 1, (hash(i, 1) - 0.5) * 0.8], i);
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return new ModelBuilder().add(geometry, "wheat").build();
}
