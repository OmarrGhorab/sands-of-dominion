import { BUILDINGS } from "../generated/data";
import { Feature, Terrain } from "../generated/interface";
import type { Ground } from "./ground";
import { TILE } from "./scale";
import type { Spot } from "./soul";

/** Tiles looked at before a way counts as too long for a stroll. */
const PATIENCE = 900;
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** Where the people of a castle can walk, as far as the picture tells. The game has its own idea of it and is not asked. */
export class Streets {
  constructor(private readonly ground: Ground, private readonly buildingAt: (x: number, y: number) => number | undefined) {}

  free(x: number, y: number): boolean {
    const { ground } = this;
    if (x < 0 || y < 0 || x >= ground.size || y >= ground.size) return false;
    const tile = y * ground.size + x;
    const terrain = ground.terrain[tile]!;
    if (terrain === Terrain.cliff || (terrain >= Terrain.shallow && terrain <= Terrain.deep)) return false;
    const feature = ground.feature[tile]!;
    if (feature !== Feature.none && feature !== Feature.game && feature !== Feature.bush) return false;
    const kind = this.buildingAt(x, y);
    return kind === undefined || BUILDINGS[kind]!.role === "gate";
  }

  freeAt([x, z]: Spot): boolean {
    return this.free(Math.floor(x / TILE), Math.floor(z / TILE));
  }

  /** The corners of a way from one place to another, the last of them the goal itself. */
  route = (from: Spot, to: Spot): Spot[] | undefined => {
    const { size } = this.ground;
    const [sx, sy, gx, gy] = [...from, ...to].map((v) => Math.floor(v / TILE)) as [number, number, number, number];
    if (!this.free(gx, gy)) return undefined;
    if (this.straight(from, to)) return [to];
    const [start, goal] = [sy * size + sx, gy * size + gx];
    const came = new Map<number, number>([[start, -1]]);
    const cost = new Map<number, number>([[start, 0]]);
    const guess = (tile: number) => Math.hypot((tile % size) - gx, Math.floor(tile / size) - gy);
    // Few enough tiles that a sorted list beats a heap.
    const open: [number, number][] = [[guess(start), start]];
    const done = new Set<number>();
    while (open.length && done.size < PATIENCE) {
      const [, tile] = open.shift()!;
      if (tile === goal) return this.pulled(from, to, came, goal);
      if (done.has(tile)) continue;
      done.add(tile);
      const [x, y] = [tile % size, Math.floor(tile / size)];
      for (const [dx, dy] of AROUND) {
        if (!this.free(x + dx, y + dy) || (dx && dy && !(this.free(x + dx, y) && this.free(x, y + dy)))) continue;
        const next = tile + dy * size + dx;
        // People keep to the roads.
        const much = cost.get(tile)! + (dx && dy ? 1.414 : 1) * (this.ground.terrain[next] === Terrain.road ? 1 : 1.25);
        if (much >= (cost.get(next) ?? Infinity)) continue;
        cost.set(next, much);
        came.set(next, tile);
        const rank = much + guess(next);
        let [low, high] = [0, open.length];
        while (low < high) { const middle = (low + high) >> 1; if (open[middle]![0] < rank) low = middle + 1; else high = middle; }
        open.splice(low, 0, [rank, next]);
      }
    }
    return undefined;
  };

  /** Only the corners that are needed. */
  private pulled(from: Spot, to: Spot, came: ReadonlyMap<number, number>, goal: number): Spot[] {
    const { size } = this.ground;
    const tiles: Spot[] = [to];
    for (let tile = came.get(goal)!; tile >= 0 && came.get(tile)! >= 0; tile = came.get(tile)!) tiles.unshift([((tile % size) + 0.5) * TILE, (Math.floor(tile / size) + 0.5) * TILE]);
    const way: Spot[] = [];
    let at = from;
    for (let i = 0; i < tiles.length - 1; i++) if (!this.straight(at, tiles[i + 1]!)) { at = tiles[i]!; way.push(at); }
    way.push(to);
    return way;
  }

  private straight(a: Spot, b: Spot): boolean {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.6);
    // The first step may lead out of a doorway.
    for (let i = 1; i <= steps; i++) {
      const spot: Spot = [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps];
      if (!this.freeAt(spot) && !(i < 3 && !this.freeAt(a))) return false;
    }
    return true;
  }
}
