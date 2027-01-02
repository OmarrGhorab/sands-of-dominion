import { signal } from "@preact/signals";
import type { GameLink } from "../game/contract";
import { hasMechanic, type MechanicKey } from "../game/mechanics";
import { officeOf, type OfficeName } from "../game/offices";
import { records, type View } from "../game/view";
import { NOMADS, PERSONALITIES, UNITS } from "../generated/data";
import {
  BuildingRecord, Controller, EventRecord, NEUTRAL, PlayerRecord, Relation, SpyState, TICKS_PER_SECOND, TileRecord, UnitFlag, UnitRecord, UNITS_PER_TILE, ViewHeaderRecord,
} from "../generated/interface";

/** Viewer id of the unrestricted spectator. */
export const SPECTATOR = 255;
/** Full health, morale, stamina, fire, work and progress. The packed records hold each as a share of one byte. */
export const FULL = 255;
const FRAME_MS = 200;
/** No winner yet is 255, like every other "nobody" in the contract. */
const NO_TEAM = 255;

export interface Selection { readonly units: ReadonlySet<number>; readonly building: number | undefined }
const NOTHING: Selection = { units: new Set(), building: undefined };

export interface PlayerInfo {
  id: number; team: number; controller: number; alive: boolean; personality: number; relation: number; offer: number; visible: boolean; score: number;
  goods: readonly number[]; income: readonly number[]; prices: readonly number[]; capacity: readonly number[];
  population: number; housing: number; unemployed: number; jobs: number; army: number; upkeep: number;
  happiness: number; happinessParts: readonly number[]; tax: number; ration: number; foodDays: number; health: number; security: number; productivity: number;
  technologies: number; researching: number; researchProgress: number; kills: number; losses: number; buildingsLost: number;
  /** Where the player's side finished, 1 for the winner. 0 while it stands. */
  place: number;
  /** Realms this player brought down. */
  conquests: number;
  /** What the viewer's spy does against this player, and until when, in ticks. After the sign: when it will be dark. */
  plot: { task: number; state: SpyState; until: number };
  /** The task for which this player sent the spy whom the viewer holds, and when the spy breaks out. */
  captive?: { task: number; escape: number };
  /** Whether the viewer's own night watch is out. */
  watch: boolean;
  /** What the viewer's last spy told about this player. It may be a lie. */
  report?: { tick: number; army: number; gold: number; food: number; people: number; mood: number; prey: number };
}
export interface UnitInfo { id: number; kind: number; owner: number; anim: number; flags: number; x: number; y: number; hp: number; morale: number; stamina: number; level: number }
export interface BuildingInfo {
  id: number; kind: number; owner: number; rotation: number; flags: number; x: number; y: number; hp: number; progress: number; workers: number; fire: number; stock: number; good: number; work: number;
}
/** A realm without a castle. Its score is the number of raids it has sent. */
export const isNomad = ({ controller, personality }: Pick<PlayerInfo, "controller" | "personality">): boolean => controller === Controller.computer && NOMADS.includes(PERSONALITIES[personality]!);
export interface GameEvent { tick: number; kind: number; player: number; a: number; b: number; x: number; y: number }

function readPlayer(words: Int32Array, at: number): PlayerInfo {
  const r = PlayerRecord;
  const held = r.captive(words, at), told = r.reportTick(words, at);
  return {
    id: r.id(words, at), team: r.team(words, at), controller: r.controller(words, at), alive: r.alive(words, at) !== 0, personality: r.personality(words, at), relation: r.relation(words, at),
    offer: r.offer(words, at), visible: r.visible(words, at) !== 0, score: r.score(words, at),
    goods: [...r.goods(words, at)], income: [...r.income(words, at)], prices: [...r.prices(words, at)], capacity: [...r.capacity(words, at)],
    population: r.population(words, at), housing: r.housing(words, at), unemployed: r.unemployed(words, at), jobs: r.jobs(words, at), army: r.army(words, at), upkeep: r.upkeep(words, at),
    happiness: r.happiness(words, at), happinessParts: [...r.happinessParts(words, at)], tax: r.tax(words, at), ration: r.ration(words, at), foodDays: r.foodDays(words, at),
    health: r.health(words, at), security: r.security(words, at), productivity: r.productivity(words, at), technologies: r.technologies(words, at),
    researching: r.researching(words, at), researchProgress: r.researchProgress(words, at), kills: r.kills(words, at), losses: r.losses(words, at), buildingsLost: r.buildingsLost(words, at),
    place: r.place(words, at), conquests: r.conquests(words, at),
    plot: { task: r.spyTask(words, at), state: r.spyState(words, at) as SpyState, until: r.spyUntil(words, at) }, watch: r.watch(words, at) !== 0,
    ...(held > 0 && { captive: { task: held - 1, escape: r.captiveUntil(words, at) } }),
    ...(told > 0 && { report: { tick: told, army: r.reportArmy(words, at), gold: r.reportGold(words, at), food: r.reportFood(words, at), people: r.reportPeople(words, at), mood: r.reportMood(words, at), prey: r.reportPrey(words, at) } }),
  };
}
function readUnit(words: Int32Array, at: number): UnitInfo {
  const r = UnitRecord;
  return { id: r.id(words, at), kind: r.kind(words, at), owner: r.owner(words, at), anim: r.anim(words, at), flags: r.flags(words, at), x: r.x(words, at), y: r.y(words, at), hp: r.hp(words, at), morale: r.morale(words, at), stamina: r.stamina(words, at), level: r.level(words, at) };
}
function readBuilding(words: Int32Array, at: number): BuildingInfo {
  const r = BuildingRecord;
  return {
    id: r.id(words, at), kind: r.kind(words, at), owner: r.owner(words, at), rotation: r.rotation(words, at), flags: r.flags(words, at), x: r.x(words, at), y: r.y(words, at), hp: r.hp(words, at),
    progress: r.progress(words, at), workers: r.workers(words, at), fire: r.fire(words, at), stock: r.stock(words, at), good: r.good(words, at), work: r.work(words, at),
  };
}

/** A way to win besides the fall of every other keep. `team` holds enough for it now and wins after `seconds` more. */
export interface Claim { way: "land" | "riches"; needed: number; held: number; team?: number; seconds?: number }

/** The one closest to the middle of all of them. */
export function middlemost<T extends { x: number; y: number }>(units: readonly T[]): T | undefined {
  const x = units.reduce((sum, unit) => sum + unit.x, 0) / units.length, y = units.reduce((sum, unit) => sum + unit.y, 0) / units.length;
  const away = (unit: T): number => (unit.x - x) ** 2 + (unit.y - y) ** 2;
  return units.length ? units.reduce((best, unit) => (away(unit) < away(best) ? unit : best)) : undefined;
}

/**
 * What the interface knows about a running match: the newest view, the map assembled from tile changes, and the
 * player's own selection. Components read `frame` to refresh five times a second instead of on all twenty views.
 */
export class MatchModel {
  readonly frame = signal(0);
  readonly selection = signal<Selection>(NOTHING);
  readonly groups = signal<readonly (readonly number[])[]>(Array.from({ length: 10 }, () => []));
  /** The player a spectator looks at. */
  readonly watched = signal(0);
  /** In a castle with two rulers, what this player decides. Undefined when that is everything. */
  readonly office = signal<OfficeName | undefined>(undefined);

  view: View | undefined;
  terrain = new Uint8Array();
  height = new Uint8Array();
  feature = new Uint8Array();
  /** Bumped when a tile changed, so the minimap knows when to repaint the ground. */
  mapVersion = 0;

  #units: Map<number, number> | undefined;
  #buildings: Map<number, number> | undefined;
  #lastFrame = 0;
  #pending: ReturnType<typeof setTimeout> | undefined;
  readonly #eventListeners = new Set<(events: readonly GameEvent[]) => void>();
  readonly #leave: () => void;

  constructor(link: GameLink) {
    this.#leave = link.onView((view) => this.#receive(view));
  }
  dispose(): void { clearTimeout(this.#pending); this.#leave(); }

  onEvents(listener: (events: readonly GameEvent[]) => void): () => void {
    this.#eventListeners.add(listener);
    return () => this.#eventListeners.delete(listener);
  }

  get viewer(): number { return this.view?.viewer ?? SPECTATOR; }
  get spectating(): boolean { return this.viewer === SPECTATOR; }
  /** Whether a command is this player's to give, and not the other ruler's. `kind` is the building it is about. */
  may(command: number, kind?: number): boolean {
    const office = this.office.value;
    return !office || (officeOf(command, kind) ?? office) === office;
  }
  get size(): number { return this.view?.size ?? 0; }
  get season(): number { return this.view ? ViewHeaderRecord.season(this.view.words, 0) : 0; }
  get day(): number { return this.view ? ViewHeaderRecord.day(this.view.words, 0) : 0; }
  get weather(): number { return this.view ? ViewHeaderRecord.weather(this.view.words, 0) : 0; }
  /** What follows the weather of now, and in how many seconds. Known for a day ahead where weather decides battles, and never elsewhere. */
  get forecast(): { weather: number; seconds: number } | undefined {
    const at = this.view ? ViewHeaderRecord.weatherAt(this.view.words, 0) : 0;
    return at > 0 ? { weather: ViewHeaderRecord.weatherNext(this.view!.words, 0), seconds: Math.max(0, at / TICKS_PER_SECOND - this.seconds) } : undefined;
  }
  /** How dark it is: 0 by day, 255 in the middle of a night. */
  get night(): number { return this.view ? ViewHeaderRecord.night(this.view.words, 0) : 0; }
  /** Seconds until the sun sets or, at night, until the night is over. Undefined in a match without nights. */
  get nightTurn(): number | undefined {
    const at = this.view ? ViewHeaderRecord.nightTurn(this.view.words, 0) : 0;
    return at > 0 ? Math.max(0, at / TICKS_PER_SECOND - this.seconds) : undefined;
  }
  get seconds(): number { return (this.view?.tick ?? 0) / TICKS_PER_SECOND; }

  /** Whether the match has one of the rules that a match may have or not. */
  plays(key: MechanicKey): boolean { return this.view !== undefined && hasMechanic(ViewHeaderRecord.options(this.view.words, 0), key); }

  players(): PlayerInfo[] {
    const view = this.view;
    return view ? [...records(view.players)].map((at) => readPlayer(view.words, at)).filter((player) => player.controller !== Controller.none) : [];
  }
  /** The team that won, or undefined while the match is open. */
  get winner(): number | undefined {
    const team = this.view ? ViewHeaderRecord.winnerTeam(this.view.words, 0) : NO_TEAM;
    return team === NO_TEAM ? undefined : team;
  }
  /** Seconds until the weakest realm falls, or undefined in a match without the reckoning. */
  get reckoning(): number | undefined {
    const at = this.view ? ViewHeaderRecord.reckoning(this.view.words, 0) : 0;
    return at > 0 ? Math.max(0, at / TICKS_PER_SECOND - this.seconds) : undefined;
  }
  /** How near this side is to winning without a siege, and who is about to. Only the ways that are open in this match. */
  claims(): Claim[] {
    if (!this.view) return [];
    const { words } = this.view, h = ViewHeaderRecord;
    const all = [
      { way: "land", needed: h.landNeeded(words, 0), held: h.landHeld(words, 0), team: h.landTeam(words, 0), until: h.landUntil(words, 0) },
      { way: "riches", needed: h.richesNeeded(words, 0), held: h.richesHeld(words, 0), team: h.richesTeam(words, 0), until: h.richesUntil(words, 0) },
    ] as const;
    return all.filter(({ needed }) => needed > 0).map(({ team, until, ...rest }) => ({ ...rest, ...(team !== NO_TEAM && { team, seconds: Math.max(0, until / TICKS_PER_SECOND - this.seconds) }) }));
  }
  /** Everybody in the order in which they would finish if the match ended now. Members of a side share its place. */
  standings(): { player: PlayerInfo; place: number }[] {
    const players = this.players();
    const sides = new Map<number, number>();
    for (const { team, alive, score } of players) if (alive) sides.set(team, (sides.get(team) ?? 0) + score);
    const placeOf = (player: PlayerInfo): number => player.place || 1 + [...sides.values()].filter((score) => score > (sides.get(player.team) ?? 0)).length;
    return players.map((player) => ({ player, place: placeOf(player) })).sort((a, b) => a.place - b.place || b.player.score - a.player.score);
  }
  /** The viewer's own player, or the watched one for a spectator. */
  me(): PlayerInfo | undefined {
    const id = this.spectating ? this.watched.value : this.viewer;
    return this.players().find((player) => player.id === id);
  }

  unit(id: number): UnitInfo | undefined {
    const at = this.#unitIndex().get(id);
    return at === undefined ? undefined : readUnit(this.view!.words, at);
  }
  building(id: number): BuildingInfo | undefined {
    const at = this.#buildingIndex().get(id);
    return at === undefined ? undefined : readBuilding(this.view!.words, at);
  }
  /** Every visible unit for which `keep` holds. `keep` gets kind and owner first, so most records are never unpacked. */
  units(keep: (kind: number, owner: number) => boolean): UnitInfo[] {
    const view = this.view;
    if (!view) return [];
    const found: UnitInfo[] = [];
    for (const at of records(view.units)) if (keep(UnitRecord.kind(view.words, at), UnitRecord.owner(view.words, at))) found.push(readUnit(view.words, at));
    return found;
  }
  buildings(keep: (kind: number, owner: number) => boolean): BuildingInfo[] {
    const view = this.view;
    if (!view) return [];
    const found: BuildingInfo[] = [];
    for (const at of records(view.buildings)) if (keep(BuildingRecord.kind(view.words, at), BuildingRecord.owner(view.words, at))) found.push(readBuilding(view.words, at));
    return found;
  }
  ownArmy(): UnitInfo[] { return this.units((kind, owner) => owner === this.viewer && UNITS[kind]!.class !== "civilian"); }

  /** How the viewer stands towards an owner. Unowned things count as peaceful: they are taken by standing near them, not by attack. */
  relationTo(owner: number): "own" | "friend" | "enemy" | "neutral" {
    if (owner === this.viewer) return "own";
    if (owner === NEUTRAL) return "neutral";
    const view = this.view;
    if (!view) return "neutral";
    let team = -1;
    for (const at of records(view.players)) if (PlayerRecord.id(view.words, at) === this.viewer) team = PlayerRecord.team(view.words, at);
    for (const at of records(view.players)) {
      if (PlayerRecord.id(view.words, at) !== owner) continue;
      if (PlayerRecord.team(view.words, at) === team) return "friend";
      const relation = PlayerRecord.relation(view.words, at);
      return relation === Relation.war ? "enemy" : relation === Relation.allied ? "friend" : "neutral";
    }
    return "neutral";
  }

  /** Selects units, or one building when there are none. */
  select(units: Iterable<number>, building?: number): void {
    const set = new Set(units);
    this.selection.value = { units: set, building: set.size ? undefined : building };
  }
  clearSelection(): void { if (this.selection.peek().units.size || this.selection.peek().building !== undefined) this.selection.value = NOTHING; }
  selectedUnits(): UnitInfo[] { return [...this.selection.value.units].flatMap((id) => this.unit(id) ?? []); }

  setGroup(index: number, units: Iterable<number>): void { this.groups.value = this.groups.peek().map((group, i) => (i === index ? [...units] : group)); }

  #receive(view: View): void {
    this.view = view;
    this.#units = this.#buildings = undefined;
    const cells = view.size * view.size;
    if (this.terrain.length !== cells) {
      this.terrain = new Uint8Array(cells);
      this.height = new Uint8Array(cells);
      this.feature = new Uint8Array(cells);
    }
    if (view.tiles.count) {
      for (const at of records(view.tiles)) {
        const index = TileRecord.index(view.words, at);
        this.terrain[index] = TileRecord.terrain(view.words, at);
        this.height[index] = TileRecord.height(view.words, at);
        this.feature[index] = TileRecord.feature(view.words, at);
      }
      this.mapVersion++;
    }
    if (view.events.count) {
      const r = EventRecord;
      const events = [...records(view.events)].map((at): GameEvent => ({ tick: r.tick(view.words, at), kind: r.kind(view.words, at), player: r.player(view.words, at), a: r.a(view.words, at), b: r.b(view.words, at), x: r.x(view.words, at), y: r.y(view.words, at) }));
      for (const listener of this.#eventListeners) listener(events);
    }
    const wait = this.#lastFrame + FRAME_MS - performance.now();
    if (wait <= 0 || this.frame.peek() === 0) this.#refresh();
    // The last view before a pause or the end of a match must not be skipped.
    else this.#pending ??= setTimeout(() => this.#refresh(), wait);
  }
  #refresh(): void {
    clearTimeout(this.#pending);
    this.#pending = undefined;
    this.#lastFrame = performance.now();
    this.#dropLost();
    this.frame.value++;
  }

  /** Dead units and destroyed buildings leave the selection. */
  #dropLost(): void {
    const { units, building } = this.selection.peek();
    const alive = [...units].filter((id) => this.#unitIndex().has(id));
    const kept = building !== undefined && this.#buildingIndex().has(building) ? building : undefined;
    if (alive.length !== units.size || kept !== building) this.selection.value = { units: new Set(alive), building: kept };
  }
  #unitIndex(): Map<number, number> { return (this.#units ??= this.#index(this.view?.units, UnitRecord.id)); }
  #buildingIndex(): Map<number, number> { return (this.#buildings ??= this.#index(this.view?.buildings, BuildingRecord.id)); }
  #index(section: View["units"] | undefined, id: (words: Int32Array, at: number) => number): Map<number, number> {
    const index = new Map<number, number>();
    if (section) for (const at of records(section)) index.set(id(this.view!.words, at), at);
    return index;
  }
}

export const has = (flags: number, flag: number): boolean => (flags & flag) !== 0;
export const hasTorch = (unit: UnitInfo): boolean => has(unit.flags, UnitFlag.torch);
export const isHolding = (unit: UnitInfo): boolean => has(unit.flags, UnitFlag.holding);
/** One's own people who pass for others. */
export const isStealthy = (unit: UnitInfo): boolean => has(unit.flags, UnitFlag.stealth);
export const tileOf = (units: number): number => Math.floor(units / UNITS_PER_TILE);
/** Center of a building in simulation units. */
export function centerOf(building: BuildingInfo, size: readonly [number, number]): { x: number; y: number } {
  const [width, depth] = building.rotation % 2 ? [size[1], size[0]] : size;
  return { x: (building.x + width / 2) * UNITS_PER_TILE, y: (building.y + depth / 2) * UNITS_PER_TILE };
}
