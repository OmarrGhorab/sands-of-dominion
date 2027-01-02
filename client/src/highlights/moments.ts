import { records, type View } from "../game/view.ts";
import { BUILDINGS, UNITS } from "../generated/data.ts";
import { BuildingRecord, EventKind, EventRecord, NEUTRAL, PlayerRecord, SpyNews, UNITS_PER_TILE, UnitRecord, ViewHeaderRecord } from "../generated/interface.ts";

/**
 * What a moment is about, which decides its title:
 * `conquest` a realm brought down, `breach` a wall or gate opened, `stand` an attack broken at home, `odds` a fight against
 * more enemies than friends, `battle` any other fight, `fall` the end of one's own realm, `town` a match without a fight.
 */
export type MomentKind = "conquest" | "breach" | "stand" | "odds" | "battle" | "fall" | "town";

export interface Moment {
  kind: MomentKind;
  /** World tick and place, in tiles, of the one thing to see. */
  tick: number; x: number; y: number;
  day: number;
  /** Ticks of the match that came before it, as far as they were recorded. */
  before: number;
  /** Enemy soldiers defeated and own ones lost in the battle it belongs to, and how many of each side were there. */
  kills: number; losses: number; mine: number; theirs: number;
  /** The player on the other side, if there was one. */
  foe: number | undefined;
  score: number;
}

/** How much an enemy's building is worth seeing fall. */
const ROLES: Partial<Record<string, number>> = { keep: 30, gate: 12, tower: 9, wall: 5 };
const OTHER_BUILDING = 2;
const CONQUEST = 45;
/** A last stand is worth showing, but any real success comes first. */
const FALL = 8;
/** Below this nothing happened that deserves the name of a fight. */
const QUIET = 4;
/** Ticks before and after the moment that belong to it. */
const BEFORE = 200;
const AFTER = 100;
/** Tiles. */
const NEAR = 15;
/** The battle around a moment, in ticks before it and in tiles: a siege goes on for longer than a clip. */
const BATTLE = 2400;
const FIELD = 32;
/** An enemy falls by the hand of somebody who stands this close, or has shot from there. */
const REACH = 16;
const HOME = 26;
/** Two clips of the same match never show the same fight. */
const APART = 900;

/** Something that happened, to the player's credit or cost. */
interface Deed { tick: number; x: number; y: number; weight: number; kill: number; loss: number; kind: "fight" | "breach" | "conquest" | "fall"; foe: number; day: number }
interface Muster { tick: number; x: number; y: number; mine: number; theirs: number }

/** Watches a whole match as the observer does and remembers what one player would like to see again. */
export class Scout {
  readonly player: number;
  readonly #deeds: Deed[] = [];
  readonly #musters: Muster[] = [];
  #kills = 0;
  #conquests = 0;
  #home: { x: number; y: number } | undefined;
  /** When the match was first looked at, and when the player's realm was last seen standing. */
  #first: number | undefined;
  #last = { tick: 0, day: 1 };

  constructor(player: number) { this.player = player; }

  /** Takes the next view. Views may be a second apart. */
  watch(view: View): void {
    const { words, tick } = view;
    const day = ViewHeaderRecord.day(words, 0);
    this.#first ??= tick;
    let team = -1;
    const teams = new Map<number, number>();
    let kills = 0;
    let conquests = 0;
    for (const at of records(view.players)) {
      const id = PlayerRecord.id(words, at);
      teams.set(id, PlayerRecord.team(words, at));
      if (id !== this.player) continue;
      team = PlayerRecord.team(words, at);
      if (PlayerRecord.alive(words, at)) this.#last = { tick, day };
      kills = PlayerRecord.kills(words, at) - this.#kills;
      conquests = PlayerRecord.conquests(words, at) - this.#conquests;
      this.#kills += kills;
      this.#conquests += conquests;
    }
    this.#home ??= this.#keep(view);
    const hostile = (owner: number): boolean => owner !== NEUTRAL && teams.get(owner) !== team;

    const fallen: Deed[] = [];
    const found: Deed[] = [];
    for (const at of records(view.events)) {
      const kind = EventRecord.kind(words, at);
      const owner = EventRecord.player(words, at);
      const a = EventRecord.a(words, at);
      const deed: Deed = { tick: EventRecord.tick(words, at), x: EventRecord.x(words, at) / UNITS_PER_TILE, y: EventRecord.y(words, at) / UNITS_PER_TILE, weight: 0, kill: 0, loss: 0, kind: "fight", foe: owner, day };
      if (kind === EventKind.unitDied) {
        const soldier = UNITS[a & 255]?.class !== "civilian";
        if (hostile(owner)) fallen.push({ ...deed, weight: soldier ? 1 : 0.3, kill: soldier ? 1 : 0 });
        else if (owner === this.player) found.push({ ...deed, weight: soldier ? 0.25 : 0, loss: 1, foe: NEUTRAL });
      } else if (kind === EventKind.buildingDestroyed && hostile(owner)) found.push({ ...deed, weight: ROLES[BUILDINGS[a]?.role ?? ""] ?? OTHER_BUILDING, kind: ROLES[BUILDINGS[a]?.role ?? ""] ? "breach" : "fight" });
      else if (kind === EventKind.spy && owner === this.player && EventRecord.b(words, at) === SpyNews.opened) found.push({ ...deed, weight: ROLES.gate!, kind: "breach", foe: a >> 8 });
      else if (kind === EventKind.playerDefeated && a === this.player && conquests > 0) found.push({ ...deed, weight: CONQUEST, kind: "conquest" });
      else if (kind === EventKind.playerDefeated && owner === this.player) found.push({ ...deed, weight: FALL, kind: "fall", foe: a });
    }
    if (!fallen.length && !found.length) return;

    const mine: { x: number; y: number }[] = [];
    const theirs: { x: number; y: number }[] = [];
    for (const at of records(view.units)) {
      if (UNITS[UnitRecord.kind(words, at)]!.class === "civilian") continue;
      const owner = UnitRecord.owner(words, at);
      if (owner === this.player) mine.push({ x: UnitRecord.x(words, at) / UNITS_PER_TILE, y: UnitRecord.y(words, at) / UNITS_PER_TILE });
      else if (hostile(owner)) theirs.push({ x: UnitRecord.x(words, at) / UNITS_PER_TILE, y: UnitRecord.y(words, at) / UNITS_PER_TILE });
    }
    const away = (one: { x: number; y: number }): number => mine.reduce((least, own) => Math.min(least, Math.hypot(own.x - one.x, own.y - one.y)), Infinity);
    // The engine counts a player's kills but does not say which they were. Those closest to the player's soldiers, then.
    const credited = fallen.map((deed) => ({ deed, far: away(deed) })).sort((one, two) => one.far - two.far).slice(0, Math.max(0, kills)).map(({ deed }) => deed);
    const deeds = [...credited, ...found.filter((deed) => deed.kind !== "breach" && deed.weight !== OTHER_BUILDING || away(deed) < REACH)];
    this.#deeds.push(...deeds);
    if (!deeds.length) return;
    const middle = { x: deeds.reduce((sum, { x }) => sum + x, 0) / deeds.length, y: deeds.reduce((sum, { y }) => sum + y, 0) / deeds.length };
    const near = (people: typeof mine): number => people.filter(({ x, y }) => Math.hypot(x - middle.x, y - middle.y) < NEAR).length;
    // Who just fell was there as well.
    this.#musters.push({ tick, ...middle, mine: near(mine) + found.filter(({ loss }) => loss).length, theirs: near(theirs) + credited.length });
  }

  /** The best moments of everything seen so far, the best one first. Never empty. */
  moments(most = 3): Moment[] {
    const deeds = this.#deeds.sort((one, two) => one.tick - two.tick);
    const found: Moment[] = [];
    let first = 0;
    for (const peak of deeds) {
      if (peak.weight < 0.9) continue;
      while (deeds[first]!.tick < peak.tick - BEFORE) first++;
      const around: Deed[] = [];
      for (let i = first; i < deeds.length && deeds[i]!.tick <= peak.tick + AFTER; i++) if (Math.hypot(deeds[i]!.x - peak.x, deeds[i]!.y - peak.y) < NEAR) around.push(deeds[i]!);
      const musters = this.#musters.filter((one) => one.tick >= peak.tick - BEFORE && one.tick <= peak.tick + AFTER && Math.hypot(one.x - peak.x, one.y - peak.y) < NEAR);
      const mine = Math.max(0, ...musters.map((one) => one.mine));
      const theirs = Math.max(0, ...musters.map((one) => one.theirs));
      // What the eye is drawn to counts twice, so that of two deeds in one fight the greater one is the moment.
      const score = (around.reduce((sum, { weight }) => sum + weight, 0) + peak.weight) * Math.sqrt(Math.min(2, Math.max(1, mine ? theirs / mine : 1)));
      found.push({
        kind: this.#kindOf(peak, mine, theirs), tick: peak.tick, x: peak.x, y: peak.y, day: peak.day, before: peak.tick - this.#first!, score, mine, theirs, foe: this.#foe(around),
        kills: 0, losses: 0,
      });
    }
    found.sort((one, two) => two.score - one.score || one.tick - two.tick);
    const chosen: Moment[] = [];
    for (const one of found) if (chosen.length < most && one.score >= QUIET && chosen.every((other) => Math.abs(other.tick - one.tick) > APART)) chosen.push(one);
    for (const one of chosen) for (const { tick, x, y, kill, loss } of deeds) {
      if (tick < one.tick - BATTLE || tick > one.tick + AFTER || Math.hypot(x - one.x, y - one.y) > FIELD) continue;
      one.kills += kill;
      one.losses += loss;
    }
    return chosen.length ? chosen : [this.#town()];
  }

  #kindOf(peak: Deed, mine: number, theirs: number): MomentKind {
    if (peak.kind !== "fight") return peak.kind;
    if (mine >= 3 && theirs >= mine * 1.5) return "odds";
    return this.#home && Math.hypot(peak.x - this.#home.x, peak.y - this.#home.y) < HOME ? "stand" : "battle";
  }
  #foe(around: readonly Deed[]): number | undefined {
    const counts = new Map<number, number>();
    for (const { foe, weight } of around) if (foe !== NEUTRAL) counts.set(foe, (counts.get(foe) ?? 0) + weight);
    return [...counts].sort(([, one], [, two]) => two - one)[0]?.[0];
  }
  #town(): Moment {
    return { kind: "town", tick: this.#last.tick, ...(this.#home ?? { x: 0, y: 0 }), day: this.#last.day, before: this.#last.tick - (this.#first ?? 0), kills: 0, losses: 0, mine: 0, theirs: 0, foe: undefined, score: 0 };
  }
  #keep({ buildings, words }: View): { x: number; y: number } | undefined {
    for (const at of records(buildings)) {
      const def = BUILDINGS[BuildingRecord.kind(words, at)]!;
      if (def.role === "keep" && BuildingRecord.owner(words, at) === this.player) return { x: BuildingRecord.x(words, at) + def.size[0] / 2, y: BuildingRecord.y(words, at) + def.size[1] / 2 };
    }
    return undefined;
  }
}
