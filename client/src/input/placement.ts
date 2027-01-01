import { signal } from "@preact/signals";
import type { GameLink, Pick, WorldRenderer } from "../game/contract";
import { BUILDINGS } from "../generated/data";
import { Reject, UNITS_PER_TILE } from "../generated/interface";
import { commands, type Orders } from "./orders";

export interface Tile { x: number; y: number }

/** Tiles of a wall line from `a` to `b`: along the longer axis first, one step at a time, without diagonal gaps. */
export function lineTiles(a: Tile, b: Tile): Tile[] {
  const tiles = [{ x: a.x, y: a.y }];
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const sx = Math.sign(b.x - a.x);
  const sy = Math.sign(b.y - a.y);
  let { x, y } = a;
  for (let i = 0, j = 0; i < dx || j < dy;) {
    if (j >= dy || (i < dx && (1 + 2 * i) * dy < (1 + 2 * j) * dx)) { x += sx; i++; } else { y += sy; j++; }
    tiles.push({ x, y });
  }
  return tiles;
}

/** North-west tile that centers a building of `size` on a ground point. */
export function cornerFor(size: readonly [number, number], rotation: number, point: { x: number; y: number }): Tile {
  const [width, depth] = rotation % 2 ? [size[1], size[0]] : size;
  return { x: Math.round(point.x / UNITS_PER_TILE - width / 2), y: Math.round(point.y / UNITS_PER_TILE - depth / 2) };
}

export interface PlacementState { kind: number; rotation: number; count: number; allowed: number; reason: Reject; /** A touch ghost waits for the Build button. */ waiting: boolean }

/** The building ghost: follows the pointer, asks the engine whether each tile is allowed, and sends the order. */
export class PlacementController {
  readonly state = signal<PlacementState | undefined>(undefined);
  #point: { x: number; y: number } | undefined;
  #start: Tile | undefined;
  #shown = "";
  #request = 0;
  readonly #checks = new Map<string, number>();

  constructor(private readonly link: GameLink, private readonly renderer: WorldRenderer, private readonly orders: Orders) {}

  get active(): boolean { return this.state.peek() !== undefined; }

  begin(kind: number): void {
    this.cancel();
    this.state.value = { kind, rotation: 0, count: 0, allowed: 0, reason: Reject.ok, waiting: false };
  }
  cancel(): void {
    this.#start = this.#point = undefined;
    this.#shown = "";
    this.#request++;
    this.#checks.clear();
    if (this.state.peek()) this.renderer.setPlacement(undefined);
    this.state.value = undefined;
  }
  rotate(): void {
    const state = this.state.peek();
    if (!state) return;
    this.state.value = { ...state, rotation: (state.rotation + 1) % 4 };
    this.#refresh();
  }
  /** The view moved on, so earlier answers from the engine may be stale. */
  recheck(): void {
    if (!this.active || !this.#point) return;
    this.#checks.clear();
    this.#shown = "";
    this.#refresh();
  }
  hover(pick: Pick): void {
    this.#point = pick;
    this.#refresh();
  }
  /** Starts a wall line. Other buildings ignore the drag. */
  press(pick: Pick): void {
    this.hover(pick);
    if (this.#draggable()) this.#start = this.#tile();
  }
  /** Ends a press. `wait` keeps the ghost for a separate confirmation. */
  async release(keep: boolean, wait = false): Promise<void> {
    const state = this.state.peek();
    if (!state) return;
    if (wait) this.state.value = { ...state, waiting: true };
    else await this.confirm(keep);
  }
  async confirm(keep: boolean): Promise<void> {
    const state = this.state.peek();
    const tile = this.#tile();
    if (!state || !tile) return;
    const start = this.#start;
    this.#start = undefined;
    const line = start && (start.x !== tile.x || start.y !== tile.y);
    const accepted = await this.orders.send(line ? commands.buildLine(state.kind, start.x, start.y, tile.x, tile.y) : commands.build(state.kind, tile.x, tile.y, state.rotation));
    // A refused building stays on the cursor so the player can move it. Walls continue until cancelled, as they come in runs.
    if (accepted && !keep && !this.#draggable()) this.cancel();
    else this.recheck();
  }

  #draggable(): boolean { return BUILDINGS[this.state.peek()?.kind ?? 0]!.drag === true; }
  #tile(): Tile | undefined {
    const state = this.state.peek();
    return state && this.#point ? cornerFor(BUILDINGS[state.kind]!.size, state.rotation, this.#point) : undefined;
  }
  #refresh(): void {
    const state = this.state.peek();
    const tile = this.#tile();
    if (!state || !tile) return;
    const key = `${this.#start?.x},${this.#start?.y}>${tile.x},${tile.y}/${state.rotation}`;
    if (key === this.#shown) return;
    this.#shown = key;
    void this.#show(state, this.#start ? lineTiles(this.#start, tile) : [tile]);
  }
  async #show(state: PlacementState, tiles: readonly Tile[]): Promise<void> {
    const request = ++this.#request;
    const codes = await Promise.all(tiles.map(async ({ x, y }) => {
      const key = `${x},${y},${state.rotation}`;
      const known = this.#checks.get(key);
      if (known !== undefined) return known;
      const code = await this.link.checkBuild(state.kind, x, y, state.rotation);
      this.#checks.set(key, code);
      return code;
    }));
    // The pointer has moved on while the engine was answering.
    if (request !== this.#request || !this.active) return;
    this.renderer.setPlacement({ kind: state.kind, rotation: state.rotation, tiles: tiles.map((tile, i) => ({ ...tile, allowed: codes[i] === Reject.ok })) });
    this.state.value = { ...this.state.peek()!, count: tiles.length, allowed: codes.filter((code) => code === Reject.ok).length, reason: (codes.find((code) => code !== Reject.ok) ?? Reject.ok) as Reject };
  }
}
