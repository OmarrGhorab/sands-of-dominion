import { UNITS } from "../generated/data.ts";
import { CastleBuildingRecord, ConquestHeaderRecord as Header, ConquestNewsRecord, ConquestOrder, ConquestRealmRecord as RealmRecord, ConquestRegionRecord as RegionRecord } from "../generated/interface.ts";
import { type Exports, Instance, type Source } from "../simulation/instance.ts";

/** Soldiers by unit kind. */
export type Force = readonly number[];
/** Realm 0 is the person, and the lords follow in the order of `PERSONALITIES`. */
export interface Realm { personality: number; regions: number; power: number; ire: number }
export interface Region {
  owner: number; standing: number; walls: number; power: number; gold: number; stone: number;
  repairGold: number; repairStone: number; recruits: number; ready: Force; tired: Force; trains: readonly boolean[];
}
export interface News { kind: number; realm: number; from: number; to: number; other: number }
export interface March { from: number; to: number; attacker: number; odds: number; force: Force }
export interface WarView {
  turn: number; difficulty: number; outcome: number; gold: number; stone: number; incomeGold: number; incomeStone: number; upkeep: number;
  held: number; needed: number; prices: Force; march?: March; realms: readonly Realm[]; regions: readonly Region[]; news: readonly News[];
}
/** Health 0 is a ruin. */
export interface Piece { kind: number; rotation: number; health: number; x: number; y: number }
export interface Battle { config: number[]; setup: number[][] }

/** Enough for every view, castle and battle. */
const ROOM = 16_384;

/** The war for Arabia. Every rule is the engine's; this only carries words. */
export class War {
  readonly #sim: Exports;
  readonly #in: Instance;
  #war = 0n;

  private constructor(instance: Instance) { this.#in = instance; this.#sim = instance.sim; }

  /** `ire` is how much each lord already hates the person, 0 to 100. */
  static async create(source: Source, seed: number, difficulty: number, ire: readonly number[]): Promise<War> {
    const made = new War(await Instance.start(source)), config = [seed, difficulty, ...ire];
    made.#war = made.#sim.sod_conquest_new(made.#in.words(config), config.length);
    if (made.#war === 0n) throw new Error("The simulation refused this war");
    return made;
  }

  static async load(source: Source, save: Uint8Array): Promise<War> {
    const made = new War(await Instance.start(source)), at = made.#in.room(save.length);
    new Uint8Array(made.#sim.memory.buffer, at, save.length).set(save);
    made.#war = made.#sim.sod_conquest_load(at, save.length);
    if (made.#war === 0n) throw new Error("This war is damaged or from another version");
    return made;
  }

  /** Words begin with a `ConquestOrder`. Returns a `Reject` code. */
  command(...words: readonly number[]): number { return this.#sim.sod_conquest_command(this.#war, this.#in.words(words), words.length); }

  march(from: number, to: number, force: Force): number { return this.command(ConquestOrder.march, from, to, ...force.flatMap((count, kind) => (count > 0 ? [kind, count] : []))); }

  /** What `Simulation.castle` says of seat 0 and of seat 1 after the battle. */
  settle(person: Int32Array, lord: Int32Array): number { return this.command(ConquestOrder.settle, ...person, ...lord); }

  view(): WarView {
    const at = this.#in.room(ROOM * 4), count = this.#sim.sod_conquest_view(this.#war, at, ROOM);
    if (count === 0) throw new Error("The war returned no view");
    const w = this.#in.read(at, count), size = Header.regions(w, 0), realms = Header.realms(w, 0), units = UNITS.length;
    const all = <T>(from: number, n: number, words: number, read: (at: number) => T): T[] => Array.from({ length: n }, (_, i) => read(from + i * words));
    const realmsAt = Header.words, regionsAt = realmsAt + realms * RealmRecord.words, newsAt = regionsAt + size * RegionRecord.words;
    const force = (words: Int32Array): number[] => Array.from(words.subarray(0, units));
    return {
      turn: Header.turn(w, 0), difficulty: Header.difficulty(w, 0), outcome: Header.outcome(w, 0), gold: Header.gold(w, 0), stone: Header.stone(w, 0),
      incomeGold: Header.incomeGold(w, 0), incomeStone: Header.incomeStone(w, 0), upkeep: Header.upkeep(w, 0), held: Header.held(w, 0), needed: Header.needed(w, 0),
      prices: force(Header.prices(w, 0)),
      ...(Header.battle(w, 0) ? { march: { from: Header.from(w, 0), to: Header.to(w, 0), attacker: Header.attacker(w, 0), odds: Header.odds(w, 0), force: force(Header.force(w, 0)) } } : {}),
      realms: all(realmsAt, realms, RealmRecord.words, (i) => ({ personality: RealmRecord.personality(w, i), regions: RealmRecord.regions(w, i), power: RealmRecord.power(w, i), ire: RealmRecord.ire(w, i) })),
      regions: all(regionsAt, size, RegionRecord.words, (i) => ({
        owner: RegionRecord.owner(w, i), standing: RegionRecord.standing(w, i), walls: RegionRecord.walls(w, i), power: RegionRecord.power(w, i), gold: RegionRecord.gold(w, i), stone: RegionRecord.stone(w, i),
        repairGold: RegionRecord.repairGold(w, i), repairStone: RegionRecord.repairStone(w, i), recruits: RegionRecord.recruits(w, i),
        ready: force(RegionRecord.ready(w, i)), tired: force(RegionRecord.tired(w, i)), trains: force(RegionRecord.trains(w, i)).map((can) => can === 1),
      })),
      news: all(newsAt, Header.news(w, 0), ConquestNewsRecord.words, (i) => ({ kind: ConquestNewsRecord.kind(w, i), realm: ConquestNewsRecord.realm(w, i), from: ConquestNewsRecord.from(w, i), to: ConquestNewsRecord.to(w, i), other: ConquestNewsRecord.other(w, i) })),
    };
  }

  castle(region: number): Piece[] {
    const at = this.#in.room(ROOM * 4), w = this.#in.read(at, this.#sim.sod_conquest_castle(this.#war, region, at, ROOM));
    return Array.from({ length: w.length / CastleBuildingRecord.words }, (_, i) => {
      const k = i * CastleBuildingRecord.words;
      return { kind: CastleBuildingRecord.kind(w, k), rotation: CastleBuildingRecord.rotation(w, k), health: CastleBuildingRecord.health(w, k), x: CastleBuildingRecord.x(w, k), y: CastleBuildingRecord.y(w, k) };
    });
  }

  /** The open battle as a match: its configuration and the commands that set it up. */
  battle(): Battle {
    const at = this.#in.room(ROOM * 4), w = Array.from(this.#in.read(at, this.#sim.sod_conquest_battle(this.#war, at, ROOM)));
    if (w.length === 0) throw new Error("No battle is open");
    const from = 1 + w[0]!;
    return { config: w.slice(1, from), setup: Array.from({ length: w[from]! }, (_, i) => w.slice(from + 1 + i * 6, from + 7 + i * 6)) };
  }

  save(): Uint8Array<ArrayBuffer> {
    const length = this.#sim.sod_conquest_save(this.#war, this.#in.room(16), 0), at = this.#in.room(length);
    if (this.#sim.sod_conquest_save(this.#war, at, length) !== length) throw new Error("The war could not be saved");
    return new Uint8Array(this.#sim.memory.buffer, at, length).slice() as Uint8Array<ArrayBuffer>;
  }
}
