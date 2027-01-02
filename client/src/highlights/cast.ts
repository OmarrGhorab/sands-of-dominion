import { records, type View } from "../game/view.ts";
import { BUILDINGS, UNITS, type BuildingKey } from "../generated/data.ts";
import { Anim, BuildingRecord, NEUTRAL, PlayerRecord, TICKS_PER_SECOND, UnitFlag, UnitRecord, UNITS_PER_TILE } from "../generated/interface.ts";
import type { Moment } from "./moments.ts";

/** Metres per tile, as in `renderer/scale.ts`. */
const TILE = 2;
const PER_UNIT = TILE / UNITS_PER_TILE;

/** A place on the ground in metres. */
export type Spot = readonly [x: number, z: number];
export type Side = "mine" | "theirs";
export interface Person { id: number; x: number; z: number; mine: boolean; fighting: boolean; /** On a wall or a tower. */ up: boolean; engine: boolean; kind: number }
interface Sample { at: number; people: readonly Person[] }

/** What a camera follows: where it is at any second, and how far it reaches around that. */
export interface Subject { at(second: number): Spot; radius: number }
export interface House { key: BuildingKey; role: string; at: Spot; /** Half of the longer side, in metres. */ half: number }

/** Metres in which people stand together. */
const CLOSE = 7;
/** Somebody who turns around is not followed by the whole picture: a camera sees the last and the next second as well. */
const SMOOTH = 0.7;

/** Who is in the scene, and where. Seconds count from the moment, metres from the corner of the map. */
export class Cast {
  readonly spot: Spot;
  /** Metres from one end of the map to the other. */
  readonly edge: number;
  /** All buildings when the scene opens, and those of the player. */
  readonly everything: readonly House[];
  readonly houses: readonly House[];
  /** What is only built while the scene runs. Nothing of it stands there yet when the cameras are chosen. */
  readonly growing: readonly House[];
  /** What comes down at the moment itself. */
  readonly ruin: House | undefined;
  readonly #samples: readonly Sample[];
  /** Houses that come down in the scene: who fights there is hidden by stones and dust. */
  readonly #dust: readonly House[];

  constructor(views: readonly View[], moment: Moment, player: number, reach = 75) {
    this.spot = [moment.x * TILE, moment.y * TILE];
    const first = views[0]!;
    this.edge = first.size * TILE;
    const teams = new Map<number, number>();
    for (const at of records(first.players)) teams.set(PlayerRecord.id(first.words, at), PlayerRecord.team(first.words, at));
    const friend = (owner: number): boolean => teams.get(owner) === teams.get(player);
    this.#samples = views.map((view) => ({ at: (view.tick - moment.tick) / TICKS_PER_SECOND, people: this.#people(view, friend, reach) }));
    const standing = houses(first);
    this.everything = standing;
    this.houses = standing.filter(({ owner }) => owner === player);
    const last = new Set(houses(views.at(-1)!).map(({ id }) => id));
    this.#dust = standing.filter(({ id }) => !last.has(id));
    // Some are begun and gone again before the scene is over.
    const everywhere = new Map(views.flatMap(houses).map((house) => [house.id, house]));
    for (const { id } of standing) everywhere.delete(id);
    this.growing = [...everywhere.values()];
    // A realm is only counted as fallen a few ticks after its keep has come down.
    const before = views.findLast(({ tick }) => tick <= moment.tick - TICKS_PER_SECOND) ?? first;
    const after = views.find(({ tick }) => tick > moment.tick + 2) ?? first;
    const left = new Set(houses(after).map(({ id }) => id));
    const away = ({ at }: House): number => Math.hypot(at[0] - this.spot[0], at[1] - this.spot[1]);
    this.ruin = houses(before).filter((one) => !left.has(one.id) && away(one) < one.half + 8).sort((one, two) => two.half - one.half || away(one) - away(two))[0];
  }

  #people(view: View, friend: (owner: number) => boolean, reach: number): Person[] {
    const { words } = view;
    const found: Person[] = [];
    for (const at of records(view.units)) {
      const kind = UnitRecord.kind(words, at);
      const owner = UnitRecord.owner(words, at);
      if (owner === NEUTRAL || UNITS[kind]!.class === "civilian") continue;
      const [x, z] = [UnitRecord.x(words, at) * PER_UNIT, UnitRecord.y(words, at) * PER_UNIT];
      if (Math.hypot(x - this.spot[0], z - this.spot[1]) > reach) continue;
      const anim = UnitRecord.anim(words, at);
      found.push({ id: UnitRecord.id(words, at), x, z, kind, mine: friend(owner), fighting: anim === Anim.attack || anim === Anim.shoot, up: (UnitRecord.flags(words, at) & UnitFlag.onWall) !== 0, engine: UNITS[kind]!.class === "siege" });
    }
    return found;
  }

  /** Everybody who can fight, at a second. */
  people(second: number): readonly Person[] {
    return (this.#samples.find(({ at }) => at >= second) ?? this.#samples.at(-1)!).people;
  }

  /** The middle of everybody of one side, weighted towards the moment. */
  middle(side: Side, second: number): Spot | undefined {
    const people = this.people(second).filter(({ mine }) => mine === (side === "mine"));
    return people.length ? center(people, ({ x, z }) => 1 / (20 + Math.hypot(x - this.spot[0], z - this.spot[1]))) : undefined;
  }

  /** Those of one side who stand closest together and matter most, followed through a part of the scene. */
  group(side: Side | "both", from: number, to: number): Subject | undefined {
    const people = this.people((from + to) / 2);
    const staying = [this.people(from), this.people(to)].map((some) => new Set(some.map(({ id }) => id)));
    const worth = (one: Person): number => {
      if (side !== "both" && one.mine !== (side === "mine")) return 0;
      const near = people.filter((other) => Math.hypot(other.x - one.x, other.z - one.z) < CLOSE);
      const friends = near.reduce((sum, { mine, fighting }) => sum + (mine === one.mine ? (fighting ? 1.5 : 1) : 0), 0);
      const enemies = near.filter(({ mine }) => mine !== one.mine).length;
      const far = Math.hypot(one.x - this.spot[0], one.z - this.spot[1]);
      return (Math.min(12, friends) + Math.min(8, enemies) * (side === "both" ? 3 : 0.5) + (one.mine && side === "both" ? 2 : 0) + (STARS.has(UNITS[one.kind]!.key) ? 2 : 0) - (one.engine || one.up ? 4 : 0)) / (1 + (far / 40) ** 2) / (this.#dust.some(({ at, half }) => Math.hypot(one.x - at[0], one.z - at[1]) < half + 3) ? 5 : 1);
    };
    const [best] = people.filter(({ id }) => staying.every((some) => some.has(id))).map((one) => ({ one, value: worth(one) })).sort((a, b) => b.value - a.value || a.one.id - b.one.id);
    if (!best || best.value <= 0) return undefined;
    const members = new Set(people.filter(({ x, z, mine }) => (side === "both" || mine === best.one.mine) && Math.hypot(x - best.one.x, z - best.one.z) < (side === "both" ? CLOSE * 0.6 : CLOSE)).map(({ id }) => id));
    const path = this.#samples.filter(({ at }) => at >= from - 1 && at <= to + 1).flatMap(({ at, people: all }) => {
      const some = all.filter(({ id }) => members.has(id));
      return some.length ? [[at, ...center(some)] as const] : [];
    });
    return {
      at: (second) => {
        const near = path.map(([at, x, z]) => ({ x, z, weight: Math.exp(-(((at - second) / SMOOTH) ** 2)) }));
        return center(near, ({ weight }) => weight + 1e-9);
      },
      radius: side === "both" ? 3 : 5,
    };
  }
}

/** Those an army looks to. */
const STARS: ReadonlySet<string> = new Set(["commander", "mounted_commander", "royal_guard", "standard_bearer", "ruler"]);

function houses({ buildings, words }: View): (House & { owner: number; id: number })[] {
  return [...records(buildings)].map((at) => {
    const { key, role, size } = BUILDINGS[BuildingRecord.kind(words, at)]!;
    const [w, h] = BuildingRecord.rotation(words, at) % 2 ? [size[1], size[0]] : size;
    return { key, role, id: BuildingRecord.id(words, at), owner: BuildingRecord.owner(words, at), at: [(BuildingRecord.x(words, at) + w / 2) * TILE, (BuildingRecord.y(words, at) + h / 2) * TILE] as const, half: Math.max(w, h) * TILE / 2 };
  });
}

function center<T extends { x: number; z: number }>(points: readonly T[], weight: (one: T) => number = () => 1): Spot {
  let [x, z, sum] = [0, 0, 0];
  for (const one of points) { const w = weight(one); x += one.x * w; z += one.z * w; sum += w; }
  return [x / sum, z / sum];
}
