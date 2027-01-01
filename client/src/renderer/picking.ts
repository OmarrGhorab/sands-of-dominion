import { Vector3 } from "three/webgpu";
import type { Ground } from "./ground";

/** Where a ray first meets the ground or the water, in metres. `reach` bounds the walk. */
export function hitGround(ground: Ground, origin: Vector3, direction: Vector3, reach: number): Vector3 | undefined {
  if (direction.y >= -1e-4) return undefined;
  const highest = 40;
  let t = Math.max(0, (origin.y - highest) / -direction.y);
  const step = 0.6 / Math.hypot(direction.x, direction.z, 0.2);
  const point = new Vector3();
  const above = (at: number) => { point.copy(direction).multiplyScalar(at).add(origin); return point.y - ground.topAt(point.x, point.z); };
  if (above(t) < 0) return point.clone();
  for (; t < reach; t += step) {
    if (above(t + step) > 0) continue;
    let low = t;
    let high = t + step;
    for (let i = 0; i < 12; i++) { const middle = (low + high) / 2; if (above(middle) > 0) low = middle; else high = middle; }
    above(high);
    return point.clone();
  }
  return undefined;
}

/** Distance along a ray to an upright box, or undefined. */
export function hitBox(origin: Vector3, direction: Vector3, low: readonly [number, number, number], high: readonly [number, number, number]): number | undefined {
  let near = 0;
  let far = Infinity;
  const o = [origin.x, origin.y, origin.z];
  const d = [direction.x, direction.y, direction.z];
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(d[axis]!) < 1e-9) { if (o[axis]! < low[axis]! || o[axis]! > high[axis]!) return undefined; continue; }
    const a = (low[axis]! - o[axis]!) / d[axis]!;
    const b = (high[axis]! - o[axis]!) / d[axis]!;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return undefined;
  }
  return near;
}
