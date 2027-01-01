import { signal } from "@preact/signals";
import type { GameLink } from "../game/contract";
import { Edit, edit } from "../game/edit";
import { records, type View } from "../game/view";
import { BUILDINGS } from "../generated/data";
import { BuildingRecord, Command, Feature, Reject, Terrain, UnitRecord, UNITS_PER_TILE } from "../generated/interface";
import { lineTiles, type Tile } from "../input/placement";
import type { MatchModel } from "../input/model";

const packed = (x: number, y: number): number => x | (y << 16);

export type Tool =
  | { kind: "terrain"; terrain: number }
  | { kind: "height"; by: number }
  | { kind: "feature"; feature: number }
  | { kind: "units"; unit: number; count: number }
  | { kind: "erase" };

/** How much a fresh deposit or grove holds. The same amounts as on generated maps. */
const AMOUNTS: Record<number, number> = { [Feature.palm]: 24, [Feature.tree]: 30, [Feature.stone]: 120, [Feature.iron]: 90, [Feature.game]: 60, [Feature.ruin]: 1, [Feature.bush]: 1 };
/** Plants stand apart, as in nature. Deposits lie close together. */
const SPACING: Record<number, number> = { [Feature.palm]: 3, [Feature.tree]: 2, [Feature.game]: 9, [Feature.ruin]: 9, [Feature.bush]: 4 };
const MAX_HEIGHT = 24;
const CLIFF_HEIGHT = 14;
const UNDO_KEPT = 200;

const wet = (terrain: number): boolean => terrain === Terrain.shallow || terrain === Terrain.water || terrain === Terrain.deep;

/** Tiles under a round brush of a diameter in tiles. */
export function brushTiles(at: Tile, diameter: number, size: number): Tile[] {
  const tiles: Tile[] = [];
  const r = (diameter - 1) / 2;
  for (let y = Math.ceil(at.y - r); y <= at.y + r; y++) for (let x = Math.ceil(at.x - r); x <= at.x + r; x++) {
    if (x >= 0 && y >= 0 && x < size && y < size && Math.hypot(x - at.x, y - at.y) <= r + 0.3) tiles.push({ x, y });
  }
  return tiles;
}

/**
 * Changes a world that is open for editing. To the building ghost it looks like a match, so that placing walls and
 * houses works as it does in the game.
 */
export class EditSession implements GameLink {
  /** The seat that gets new buildings and units. */
  readonly owner = signal(0);
  readonly canUndo = signal(false);
  /** Changes since the last save. */
  readonly changed = signal(false);
  /** Why the last attempt changed nothing. */
  readonly refused = signal<Reject>(Reject.ok);
  /** For every stroke the commands that take it back, newest last. */
  readonly #undo: number[][][] = [];
  #stroke: number[][] | undefined;
  /** Tiles that this stroke has painted. */
  readonly #painted = new Set<number>();

  constructor(private readonly match: GameLink, private readonly model: () => MatchModel) {}

  onView(listener: (view: View) => void): () => void { return this.match.onView(listener); }
  inspect(): Promise<undefined> { return Promise.resolve(undefined); }
  checkBuild(kind: number, x: number, y: number, rotation: number): Promise<number> { return this.match.checkBuild(kind, x, y, rotation); }
  close(): void { this.match.close(); }

  /** Takes the building orders of the ghost. Everything else belongs to a running match. */
  async send([command, kind = 0, a = 0, b = 0, c = 0]: readonly number[]): Promise<number> {
    const tiles = command === Command.build ? [{ x: a, y: b }] : command === Command.buildLine ? lineTiles({ x: a & 0xffff, y: a >>> 16 }, { x: b & 0xffff, y: b >>> 16 }) : [];
    if (!tiles.length) return Reject.notAvailable;
    this.begin();
    const codes = await Promise.all(tiles.map((tile) => this.#place(kind, tile, command === Command.build ? c : 0, this.owner.peek())));
    this.end();
    return codes.includes(Reject.ok) ? Reject.ok : codes[0]!;
  }

  begin(): void { this.end(); this.#stroke = []; this.#painted.clear(); this.refused.value = Reject.ok; }
  end(): void {
    if (this.#stroke?.length) {
      this.#undo.push(this.#stroke);
      if (this.#undo.length > UNDO_KEPT) this.#undo.shift();
      this.canUndo.value = this.changed.value = true;
    }
    this.#stroke = undefined;
  }
  undo(): void {
    this.end();
    for (const words of (this.#undo.pop() ?? []).reverse()) void this.match.send(words);
    this.canUndo.value = this.#undo.length > 0;
    this.changed.value = true;
  }

  /** Uses a tool on the ground. Called for every move of the pointer, so each stroke touches a tile once. */
  paint(tool: Tool, at: Tile, brush: number): void {
    const { size } = this.model();
    const fresh = (tool.kind === "units" ? [at] : brushTiles(at, brush, size)).filter(({ x, y }) => x >= 0 && y >= 0 && x < size && y < size && !this.#painted.has(y * size + x));
    for (const tile of fresh) {
      this.#painted.add(tile.y * size + tile.x);
      if (tool.kind === "erase") this.#erase(tile);
      else if (tool.kind === "units") this.#units(tool.unit, tool.count, tile, this.owner.peek());
      else this.#ground(tool, tile);
    }
  }

  #ground(tool: Extract<Tool, { kind: "terrain" | "height" | "feature" }>, { x, y }: Tile): void {
    const model = this.model();
    const at = y * model.size + x;
    const old = { terrain: model.terrain[at]!, height: model.height[at]!, feature: model.feature[at]! };
    const next = { ...old };
    if (tool.kind === "terrain") {
      next.terrain = tool.terrain;
      if (wet(tool.terrain)) { next.height = 0; next.feature = Feature.none; }
      else if (tool.terrain === Terrain.cliff) { next.height = Math.max(old.height, CLIFF_HEIGHT); next.feature = Feature.none; }
      else if (old.terrain === Terrain.cliff || wet(old.terrain)) next.height = 2;
      if (tool.terrain === Terrain.road) next.feature = Feature.none;
    } else if (tool.kind === "height") {
      if (wet(old.terrain)) return;
      next.height = Math.max(0, Math.min(MAX_HEIGHT, old.height + tool.by));
    } else {
      if (wet(old.terrain) || old.terrain === Terrain.cliff) return;
      const spacing = SPACING[tool.feature] ?? 1;
      if (tool.feature !== Feature.none && (x * 7 + y * 13 + ((x * y) % 5)) % spacing) return;
      next.feature = tool.feature;
    }
    if (next.terrain === old.terrain && next.height === old.height && next.feature === old.feature) return;
    const words = (tile: typeof old): number[] => edit(Edit.tile, packed(x, y), tile.terrain | (tile.height << 8), tile.feature | ((AMOUNTS[tile.feature] ?? 0) << 8));
    void this.#do(words(next), words(old));
  }

  async #place(kind: number, { x, y }: Tile, rotation: number, owner: number): Promise<number> {
    const def = BUILDINGS[kind]!;
    const words = (at: Tile, turn: number): number[] => edit(Edit.building, kind | (owner << 8) | (turn << 16), packed(at.x, at.y));
    const [width, depth] = rotation % 2 ? [def.size[1], def.size[0]] : def.size;
    // A realm has one keep. Placing it again moves it, and so does taking that back.
    const keep = def.role === "keep" ? this.model().buildings((k, o) => k === kind && o === owner)[0] : undefined;
    return this.#do(words({ x, y }, rotation), keep ? words(keep, keep.rotation) : edit(Edit.erase, packed(x + (width >> 1), y + (depth >> 1))));
  }

  #units(unit: number, count: number, tile: Tile, owner: number): void {
    // Where they end up depends on the ground, so taking it back clears the whole square around.
    const reach = Math.ceil(Math.sqrt(count)) + 1;
    const clear = brushTiles(tile, reach * 2 + 1, this.model().size).filter(({ x, y }) => !this.#unitsOn(x, y).length).map(({ x, y }) => edit(Edit.erase, packed(x, y)));
    void this.match.send(edit(Edit.units, unit | (owner << 8) | (count << 16), packed(tile.x, tile.y))).then((code) => { if (code === Reject.ok) this.changed.value = true; else this.refused.value = code as Reject; });
    this.#stroke?.push(...clear.filter((words) => !this.#buildingOn(words[2]! & 0xffff, words[2]! >>> 16)));
  }

  #erase({ x, y }: Tile): void {
    const building = this.#buildingOn(x, y);
    const back: number[][] = [];
    if (building) {
      if (BUILDINGS[building.kind]!.role === "keep") return;
      back.push(edit(Edit.building, building.kind | (building.owner << 8) | (building.rotation << 16), packed(building.x, building.y)));
    }
    for (const { kind, owner } of this.#unitsOn(x, y)) back.push(edit(Edit.units, kind | (owner << 8) | (1 << 16), packed(x, y)));
    if (!back.length) return;
    void this.match.send(edit(Edit.erase, packed(x, y)));
    this.#stroke?.push(...back);
    // The rest of the building is gone with this tile.
    if (building) for (const tile of this.#tilesOf(building)) this.#painted.add(tile.y * this.model().size + tile.x);
  }

  #tilesOf({ kind, rotation, x, y }: { kind: number; rotation: number; x: number; y: number }): Tile[] {
    const { size } = BUILDINGS[kind]!;
    const [width, depth] = rotation % 2 ? [size[1], size[0]] : size;
    return Array.from({ length: width * depth }, (_, i) => ({ x: x + (i % width), y: y + Math.floor(i / width) }));
  }
  #buildingOn(x: number, y: number): { kind: number; owner: number; rotation: number; x: number; y: number } | undefined {
    const view = this.model().view;
    if (!view) return undefined;
    const r = BuildingRecord;
    for (const at of records(view.buildings)) {
      const left = r.x(view.words, at), top = r.y(view.words, at);
      if (x < left || y < top || x > left + 9 || y > top + 9) continue;
      const building = { kind: r.kind(view.words, at), owner: r.owner(view.words, at), rotation: r.rotation(view.words, at), x: left, y: top };
      if (this.#tilesOf(building).some((tile) => tile.x === x && tile.y === y)) return building;
    }
    return undefined;
  }
  #unitsOn(x: number, y: number): { kind: number; owner: number }[] {
    const view = this.model().view;
    if (!view) return [];
    const found: { kind: number; owner: number }[] = [];
    for (const at of records(view.units)) {
      if (Math.floor(UnitRecord.x(view.words, at) / UNITS_PER_TILE) === x && Math.floor(UnitRecord.y(view.words, at) / UNITS_PER_TILE) === y) found.push({ kind: UnitRecord.kind(view.words, at), owner: UnitRecord.owner(view.words, at) });
    }
    return found;
  }

  async #do(words: number[], back: number[]): Promise<number> {
    const stroke = this.#stroke;
    const code = await this.match.send(words);
    if (code !== Reject.ok) { this.refused.value = code as Reject; return code; }
    if (stroke && stroke === this.#stroke) stroke.push(back);
    else if (stroke) {
      // The engine answered after the stroke had ended.
      if (!stroke.length) { this.#undo.push(stroke); this.canUndo.value = this.changed.value = true; }
      stroke.push(back);
    }
    return code;
  }
}
