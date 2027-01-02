export interface Point { x: number; y: number }

/** As wide as the gap between the edge of the screen and the map or the buttons, which the pointer must reach in peace. */
const BAND = 14;

/** Which way a pointer at the edge of the screen moves the camera: -1, 0 or 1 each way. */
export function edgePush({ x, y }: Point, width: number, height: number): Point {
  const push = (at: number, size: number): number => (at < BAND ? -1 : at >= size - BAND ? 1 : 0);
  return { x: push(x, width), y: push(y, height) };
}

/**
 * Where a pointer crossed the edge of the window, from the last place and movement that were reported inside it.
 * Browsers disagree about the place they report for the leaving itself.
 */
export function exitOf({ x, y, dx, dy }: Point & { dx: number; dy: number }, width: number, height: number): Point {
  /** How many more such movements reach an edge. */
  const steps = (at: number, by: number, size: number): number => (by ? Math.max(0, by > 0 ? size - 1 - at : at) / Math.abs(by) : Infinity);
  const [across, down] = [steps(x, dx, width), steps(y, dy, height)];
  const far = Math.min(across, down);
  if (far === Infinity) return { x, y };
  return { x: across === far ? (dx > 0 ? width - 1 : 0) : x + dx * far, y: down === far ? (dy > 0 ? height - 1 : 0) : y + dy * far };
}
