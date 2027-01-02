import { computed, signal } from "@preact/signals";
import type { GameLink } from "../game/contract.ts";
import { Edit, edit } from "../game/edit.ts";
import type { View } from "../game/view.ts";
import { BUILDINGS, CASTLE_PRICES, CHALLENGE, GARRISON_PRICES, UNITS } from "../generated/data.ts";
import { Command, Reject } from "../generated/interface.ts";
import { lineTiles, type Tile } from "../input/placement.ts";
import { buildingEdit, manEdit, YARD_CORNER, type Castle } from "./castle.ts";

export type Building = Castle["buildings"][number];
export type Man = Castle["men"][number];

/** Tiles along one side of the yard. */
export const YARD_SIZE = CHALLENGE.yard * 2 + 1;
export const KEEP = BUILDINGS.findIndex(({ role }) => role === "keep");
const UNDO_KEPT = 200;

const BUILDING_PRICES = BUILDINGS.map(({ key }) => CASTLE_PRICES.get(key) ?? 0);
const MAN_PRICES = UNITS.map(({ key }) => GARRISON_PRICES.get(key) ?? 0);
/** What a castle costs. The engine decides whether it may be that much; this is for the purse on the screen. */
export const costOf = ({ buildings, men }: Castle): number => buildings.reduce((sum, [kind]) => sum + BUILDING_PRICES[kind]!, 0) + men.reduce((sum, [kind]) => sum + MAN_PRICES[kind]!, 0);

/** The tiles of a building, counted from the corner of the yard. */
export function footprint([kind, x, y, rotation]: Building): Tile[] {
  const { size } = BUILDINGS[kind]!;
  const [width, depth] = rotation % 2 ? [size[1], size[0]] : size;
  return Array.from({ length: width * depth }, (_, i) => ({ x: x + (i % width), y: y + Math.floor(i / width) }));
}
const spot = (x: number, y: number): number => (y + YARD_SIZE) * YARD_SIZE * 4 + x;
const spotsOf = (buildings: readonly Building[]): Set<number> => new Set(buildings.flatMap(footprint).map(({ x, y }) => spot(x, y)));
const touches = (building: Building, spots: ReadonlySet<number>): boolean => footprint(building).some(({ x, y }) => spots.has(spot(x, y)));
const within = (building: Building, spots: ReadonlySet<number>): boolean => footprint(building).every(({ x, y }) => spots.has(spot(x, y)));
const key = (one: Building | Man): string => one.join();
const keys = (list: readonly (Building | Man)[]): Set<string> => new Set(list.map(key));
const lacks = <T extends Building | Man>(list: readonly T[], others: readonly T[]): T[] => { const known = keys(others); return list.filter((one) => !known.has(key(one))); };
export const same = (a: Castle, b: Castle): boolean => a.buildings.length === b.buildings.length && a.men.length === b.men.length && !lacks(a.buildings, b.buildings).length && !lacks(a.men, b.men).length;

export const buildingAt = ({ buildings }: Castle, x: number, y: number): Building | undefined => buildings.find((one) => footprint(one).some((tile) => tile.x === x && tile.y === y));
export const manAt = ({ men }: Castle, x: number, y: number): Man | undefined => men.find((man) => man[1] === x && man[2] === y);

/** Where a man stands once the building on his tile has changed: up on it, on the ground, or nowhere. */
function resettle(plan: Castle, spots: ReadonlySet<number>): Castle {
  const men = plan.men.flatMap((man): Man[] => {
    const [kind, x, y, , duty] = man;
    if (!spots.has(spot(x, y))) return [man];
    const on = buildingAt(plan, x, y);
    const def = on && BUILDINGS[on[0]]!;
    if (def && !def.top && def.role !== "trench" && def.role !== "gate") return [];
    return [[kind, x, y, def?.top ? 1 : 0, duty]];
  });
  return { ...plan, men };
}

/**
 * The castle with one more building, or why it can't be there. What it covers completely makes room, so a tower goes up in
 * the middle of a wall, and a wall that is drawn up to a tower leaves the tower alone. A castle has one keep.
 */
function raise(plan: Castle, building: Building): Castle | Reject {
  const spots = spotsOf([building]);
  const gone = plan.buildings.filter((one) => touches(one, spots) || (building[0] === KEEP && one[0] === KEEP));
  if (gone.some((one) => !within(one, spots) && !(building[0] === KEEP && one[0] === KEEP))) return Reject.occupied;
  const next = resettle({ ...plan, buildings: [...lacks(plan.buildings, gone), building] }, new Set([...spots, ...spotsOf(gone)]));
  return costOf(next) > CHALLENGE.castleGold ? Reject.tooExpensive : next;
}

const EMPTY: Omit<Castle, "land"> = { buildings: [], men: [] };

/**
 * A castle under construction. It is a plan first: every change is made to the plan, the difference goes to a world that
 * only shows it, and what the engine refuses leaves the plan again. To the building ghost it looks like a match, so that
 * walls go up as they do in the game.
 */
export class CastleDraft implements GameLink {
  readonly plan;
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);
  /** Why the last attempt changed nothing, or not all of it. */
  readonly refused = signal<Reject>(Reject.ok);
  readonly #kept;
  /** Changes since the castle was last kept. */
  readonly changed;
  readonly cost;
  #undo: Castle[] = [];
  #redo: Castle[] = [];
  /** The castle as it was when the hand came down. */
  #before: Castle | undefined;

  constructor(private readonly match: GameLink, castle: Castle) {
    this.plan = signal<Castle>({ land: castle.land, ...EMPTY });
    this.#kept = signal(castle);
    this.changed = computed(() => !same(this.plan.value, this.#kept.value));
    this.cost = computed(() => costOf(this.plan.value));
    void this.#change(castle);
  }

  onView(listener: (view: View) => void): () => void { return this.match.onView(listener); }
  inspect(): Promise<undefined> { return Promise.resolve(undefined); }
  close(): void { this.match.close(); }

  /** The engine sees what stands there now. What is going to make room, and the gold that comes back for it, is no reason. */
  async checkBuild(kind: number, x: number, y: number, rotation: number): Promise<number> {
    const code = await this.match.checkBuild(kind, x, y, rotation);
    if (code !== Reject.occupied && code !== Reject.tooExpensive) return code;
    const next = raise(this.plan.peek(), [kind, x - YARD_CORNER, y - YARD_CORNER, rotation]);
    return typeof next === "number" ? next : Reject.ok;
  }

  /** Takes the building orders of the ghost. Everything else belongs to a running match. */
  async send([command, kind = 0, a = 0, b = 0, c = 0]: readonly number[]): Promise<number> {
    const tiles = command === Command.build ? [{ x: a, y: b }] : command === Command.buildLine ? lineTiles({ x: a & 0xffff, y: a >>> 16 }, { x: b & 0xffff, y: b >>> 16 }) : [];
    if (!tiles.length) return Reject.notAvailable;
    const rotation = command === Command.build ? c : 0;
    this.begin();
    const wanted = tiles.map(({ x, y }): Building => [kind, x - YARD_CORNER, y - YARD_CORNER, rotation]);
    let plan = this.plan.peek();
    let reason: Reject = Reject.ok;
    for (const building of wanted) {
      const next = raise(plan, building);
      if (typeof next === "number") reason = next; else plan = next;
    }
    const refused = await this.#change(plan);
    this.end();
    const standing = keys(this.plan.peek().buildings);
    return wanted.some((building) => standing.has(key(building))) ? Reject.ok : refused !== Reject.ok ? refused : reason;
  }

  /** Puts a man on a tile of the world, in place of whoever stood there. */
  station(unit: number, duty: number, at: Tile): void {
    const [x, y] = [at.x - YARD_CORNER, at.y - YARD_CORNER];
    const plan = this.plan.peek();
    const on = buildingAt(plan, x, y);
    const man: Man = [unit, x, y, on && BUILDINGS[on[0]]!.top ? 1 : 0, duty];
    const there = manAt(plan, x, y);
    if (there && key(there) === key(man)) return;
    const next = { ...plan, men: [...plan.men.filter((one) => one !== there), man] };
    if (costOf(next) > CHALLENGE.castleGold) { this.refused.value = Reject.tooExpensive; return; }
    void this.#change(next);
  }

  /** First the man goes, and only then what he stands on. The keep stays. */
  erase(at: Tile): void {
    const [x, y] = [at.x - YARD_CORNER, at.y - YARD_CORNER];
    const plan = this.plan.peek();
    const man = manAt(plan, x, y);
    const building = man ? undefined : buildingAt(plan, x, y);
    if (man) void this.#change({ ...plan, men: plan.men.filter((one) => one !== man) });
    else if (building && building[0] !== KEEP) void this.#change(resettle({ ...plan, buildings: plan.buildings.filter((one) => one !== building) }, spotsOf([building])));
  }

  begin(): void { this.end(); this.#before = this.plan.peek(); this.refused.value = Reject.ok; }
  end(): void {
    const before = this.#before;
    this.#before = undefined;
    if (!before || same(before, this.plan.peek())) return;
    this.#undo.push(before);
    if (this.#undo.length > UNDO_KEPT) this.#undo.shift();
    this.#redo = [];
    this.#count();
  }
  undo(): void { this.end(); this.#travel(this.#undo, this.#redo); }
  redo(): void { this.end(); this.#travel(this.#redo, this.#undo); }
  /** The castle as it is now has been saved. */
  keep(): void { this.#kept.value = this.plan.peek(); }

  #travel(from: Castle[], to: Castle[]): void {
    const now = this.plan.peek();
    let next = from.pop();
    // A change that the engine refused altogether left nothing to take back.
    while (next && same(next, now)) next = from.pop();
    if (next) { to.push(now); void this.#change(next); }
    this.refused.value = Reject.ok;
    this.#count();
  }
  #count(): void { this.canUndo.value = this.#undo.length > 0; this.canRedo.value = this.#redo.length > 0; }

  /** Makes the castle look like `next`, and answers with the first thing that the engine refused. */
  async #change(next: Castle): Promise<Reject> {
    const old = this.plan.peek();
    const gone = lacks(old.buildings, next.buildings), fresh = lacks(next.buildings, old.buildings);
    const hired = lacks(next.men, old.men);
    // Whoever stands where something changes steps aside for it.
    const spots = spotsOf([...gone, ...fresh]);
    const aside = lacks(next.men, hired).filter(([, x, y]) => spots.has(spot(x, y)));
    const coming = [...hired, ...aside];
    this.plan.value = next;
    const clear = ([, x, y]: Building | Man, people: 0 | 1): void => void this.match.send(edit(Edit.erase, (x + YARD_CORNER) | ((y + YARD_CORNER) << 16), people));
    for (const man of [...lacks(old.men, next.men), ...aside]) clear(man, 1);
    for (const building of gone) clear(building, 0);
    const [raised, stationed] = await Promise.all([Promise.all(fresh.map((one) => this.match.send(buildingEdit(one)))), Promise.all(coming.map((one) => this.match.send(manEdit(one))))]);
    const reason = ([...raised, ...stationed].find((code) => code !== Reject.ok) ?? Reject.ok) as Reject;
    if (reason === Reject.ok) return reason;

    const ruined = fresh.filter((_, i) => raised[i] !== Reject.ok), turnedAway = coming.filter((_, i) => stationed[i] !== Reject.ok);
    const now = this.plan.peek();
    const left: Castle = { ...now, buildings: lacks(now.buildings, ruined), men: lacks(now.men, turnedAway) };
    this.plan.value = left;
    // What made room for something that never came returns, with the men on it.
    const taken = spotsOf(left.buildings), wanted = spotsOf(ruined);
    const back = gone.filter((one) => !touches(one, taken) && (touches(one, wanted) || (one[0] === KEEP && !left.buildings.some(([kind]) => kind === KEEP))));
    const ground = new Set([...spotsOf(back), ...turnedAway.map(([, x, y]) => spot(x, y))]);
    const people = lacks(old.men, turnedAway).filter(([, x, y]) => ground.has(spot(x, y)) && !manAt(left, x, y));
    if (back.length || people.length) await this.#change({ ...left, buildings: [...left.buildings, ...back], men: [...left.men, ...people] });
    return (this.refused.value = reason);
  }
}
