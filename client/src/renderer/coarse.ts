import { BufferAttribute } from "three/webgpu";
import { STRIDE, type Model } from "./model";
import { materialId } from "./palette";

/** From this zoom on, seen from higher up, buildings and plants are drawn with the coarse models. */
export const COARSE_ZOOM = 0.45;
/** Positions this close, in metres, become one. At `COARSE_ZOOM` that is two or three pixels, and fewer from higher up. */
const CELL = 0.3;
/** Every second leaf goes, and the others grow by this much to cover for it. */
const LEAF = 1.38;
const NORMAL = 3, MATERIAL = 6, MOTION = 7, PARENT = 8;

/**
 * The same model with about half the triangles, for when it is small on the screen. Points in one cell of a grid are
 * merged if they face the same way and belong to the same material and moving part; triangles that shrink to a line are
 * gone. Leaves are loose triangles, which a grid would only tear apart, so they are thinned out instead.
 */
export function coarse({ vertices, index, ...model }: Model): Model {
  const points: number[] = [], indices: number[] = [];
  const cellIds = new Map<string, number>(), seen = new Map<string, number>(), drawn = new Set<string>();
  const key = (at: number, offset: number, scale: number): string => `${Math.round(vertices[at + offset]! * scale)},${Math.round(vertices[at + offset + 1]! * scale)},${Math.round(vertices[at + offset + 2]! * scale)}`;
  const copy = (at: number): number => { for (let k = 0; k < STRIDE; k++) points.push(vertices[at + k]!); return points.length / STRIDE - 1; };
  /** The cell a vertex lies in, and the vertex that stands for it. */
  const merge = (at: number): [cell: number, vertex: number] => {
    const place = key(at, 0, 1 / CELL);
    let cell = cellIds.get(place);
    if (cell === undefined) cellIds.set(place, (cell = cellIds.size));
    const kind = `${cell}:${key(at, NORMAL, 1.4)}:${vertices[at + MATERIAL]}:${vertices[at + MOTION]}:${vertices[at + PARENT]}`;
    let vertex = seen.get(kind);
    if (vertex === undefined) seen.set(kind, (vertex = copy(at)));
    return [cell, vertex];
  };
  const foliage = materialId("foliage");
  let leaves = 0;
  for (let t = 0; t < index.count; t += 3) {
    const at = [0, 1, 2].map((k) => index.getX(t + k) * STRIDE);
    if (vertices[at[0]! + MATERIAL] === foliage) {
      if (leaves++ % 2) continue;
      const middle = [0, 1, 2].map((axis) => at.reduce((sum, a) => sum + vertices[a + axis]!, 0) / 3);
      for (const a of at) {
        const vertex = copy(a);
        middle.forEach((m, axis) => { points[vertex * STRIDE + axis] = m + (vertices[a + axis]! - m) * LEAF; });
        indices.push(vertex);
      }
      continue;
    }
    const [[a, x], [b, y], [c, z]] = at.map(merge) as [[number, number], [number, number], [number, number]];
    if (a === b || b === c || c === a) continue;
    // Small steps leave the same triangle behind many times.
    const turned = x < y && x < z ? [x, y, z] : y < z ? [y, z, x] : [z, x, y];
    if (drawn.has(turned.join())) continue;
    drawn.add(turned.join());
    indices.push(...turned);
  }
  return { ...model, vertices: new Float32Array(points), index: new BufferAttribute(points.length / STRIDE > 65535 ? new Uint32Array(indices) : new Uint16Array(indices), 1) };
}
