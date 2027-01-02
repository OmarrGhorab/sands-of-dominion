import { BUILDINGS } from "../generated/data";

/** Where a tunnel ends, in tiles, and how much of it is dug, from 0 to 1. */
export interface Tunnel { x: number; y: number; ready: boolean; dug: number }

const ENTRANCE = BUILDINGS.findIndex((def) => def.role === "tunnel");

/** Reads the last word of an entrance, as `World.tunnel_word` in the engine writes it. Undefined where the viewer doesn't know where it leads. */
export function tunnelOf({ kind, x, y, stock, good, work }: { kind: number; x: number; y: number; stock: number; good: number; work: number }): Tunnel | undefined {
  if (kind !== ENTRANCE || !stock) return undefined;
  return { x: x + (stock & 255) - 128, y: y + (stock >> 8) - 128, ready: good === 1, dug: work / 255 };
}
