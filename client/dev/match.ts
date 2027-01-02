import { signal } from "@preact/signals";
import type { GameLink } from "../src/game/contract";
import { View } from "../src/game/view";
import { BUILDINGS, GOODS, RULERS, TECHNOLOGIES, UNITS, type BuildingKey, type GoodKey, type UnitKey } from "../src/generated/data";
import {
  ABI_VERSION, Anim, BuildingFlag, BuildingRecord, Command, Controller, Diplomacy, EventKind, EventRecord, Feature, Fog, Freed, InspectRecord, MAX_PLAYERS, NEUTRAL, PlayerRecord, Reject, Relation, RulerState, Season, Terrain, TileRecord, UnitFlag, UnitRecord, UNITS_PER_TILE, ViewHeaderRecord,
} from "../src/generated/interface";
import { ALL_MECHANICS } from "../src/game/mechanics";
import { FULL } from "../src/input/model";
import type { MatchClock } from "../src/ui/hud";

/**
 * A hand-written match for working on the interface without the engine. It answers orders just enough to exercise every
 * control. It is no model of the rules: nothing fights, and prices, moods and incomes stay put.
 */
const SIZE = 96;
const ME = 0;
const RECKONING_TICK = 14 * 1200;
/** The last words of a player: state, unit, ransom and powers of the ruler. Before them stand the place and the conquests. */
const RULER = PlayerRecord.words - 6;
const PLACE = RULER - 2;
const good = (key: GoodKey): number => GOODS.findIndex((def) => def.key === key);
const goods = (values: Partial<Record<GoodKey, number>>): number[] => GOODS.map(({ key }) => values[key] ?? 0);
const buildingKind = (key: BuildingKey): number => BUILDINGS.findIndex((def) => def.key === key);
const unitKind = (key: UnitKey): number => UNITS.findIndex((def) => def.key === key);

/** The fixture counts in percent, the records in shares of a byte. */
const share = (percent: number): number => Math.round((percent / 100) * FULL);

interface Unit { id: number; kind: number; owner: number; x: number; y: number; hp: number; morale: number; stamina: number; level: number; anim: number; flags: number; goal?: { x: number; y: number } | undefined }
interface Building { id: number; kind: number; owner: number; x: number; y: number; rotation: number; hp: number; progress: number; workers: number; flags: number; fire: number; stock: number; good: number; work: number; queue: number[]; queueProgress: number; rally: [number, number] }
interface Event { kind: number; player: number; a: number; b: number; x: number; y: number }

function playerWords(p: { id: number; team: number; controller: number; alive?: boolean; personality?: number; relation?: number; offer?: number; score: number; goods?: number[]; population?: number; army?: number; happiness?: number; kills?: number; losses?: number; place?: number; conquests?: number }): number[] {
  return [
    p.id | (p.team << 8) | (p.controller << 16) | ((p.alive ?? true ? 1 : 0) << 24), (p.personality ?? 0) | ((p.relation ?? 0) << 8) | ((p.offer ?? 0) << 16) | (1 << 24), p.score,
    ...(p.goods ?? goods({})), ...goods({ gold: 12, wood: 6, stone: 9, iron: -1, water: 3, wheat: 8, flour: 2, bread: 6, meat: -2, fruit: 1, cheese: -1 }), ...GOODS.map(({ price }) => price),
    1600, 1000, 800, 400, p.population ?? 0, 160, 6, 74, p.army ?? 0, 62, p.happiness ?? 60, -4, 6, 9, 5, 4, 12, -3, 2, -6, 3, 2, 2, 9, 81, 64, 90, 0b101, -1, 0, p.kills ?? 0, p.losses ?? 0, 2, 0, p.place ?? 0, p.conquests ?? 0,
    RulerState.none | (NEUTRAL << 8), 0, 0, 0, 0, 0,
  ];
}

/** What the engine tells about a realm that is neither one's own nor an ally's: who it is, its score, and where it finished. */
const veiled = (words: readonly number[]): number[] => words.map((word, i) => (i === 1 ? word & 0xffffff : i < 3 || (i >= PLACE && i <= RULER) ? word : 0));

export class FixtureMatch implements GameLink, MatchClock {
  readonly speed = signal(1);
  readonly paused = signal(false);
  readonly sent: number[][] = [];
  #tick = 13 * 1200 + 300;
  #winner = 255;
  #next = 1;
  #fresh = true;
  readonly #listeners = new Set<(view: View) => void>();
  readonly #units: Unit[] = [];
  readonly #buildings: Building[] = [];
  readonly #tiles: number[][] = [];
  #events: Event[] = [];
  #night: readonly [gloom: number, turn: number] = [0, 0];
  #claims: readonly number[] = [0, 0, NEUTRAL, 0, 0, 0, NEUTRAL, 0];
  readonly #players: number[][];
  readonly #timer: number;

  /** `reckoning` seats ten realms in the kind of match in which the weakest falls every few days. */
  constructor(private readonly viewer: number = ME, private readonly reckoning = false) {
    this.#players = [
      playerWords({ id: 0, team: 0, controller: Controller.human, score: 4820, population: 148, army: 50, happiness: 72, kills: 64, losses: 21, goods: goods({ gold: 2450, wood: 820, stone: 1310, iron: 8, water: 410, wheat: 120, flour: 34, bread: 310, meat: 90, fruit: 140, fish: 0, cheese: 100, swords: 14, spears: 32, bows: 25, crossbows: 4, shields: 12, leather_armor: 6, metal_armor: 9, horses: 5 }) }),
      playerWords({ id: 1, team: 1, controller: Controller.computer, personality: 3, relation: Relation.war, score: 5140, population: 171, army: 72, kills: 31, losses: 48 }),
      playerWords({ id: 2, team: 2, controller: Controller.computer, personality: 2, relation: Relation.peace, offer: Diplomacy.offerAlliance, score: 3975, population: 126, army: 28, kills: 9, losses: 14 }),
      playerWords({ id: 3, team: 3, controller: Controller.computer, personality: 5, relation: Relation.ceasefire, alive: false, score: 1220, kills: 12, losses: 33 }),
    ];
    if (reckoning) {
      for (let id = 4; id < MAX_PLAYERS; id++) this.#players.push(playerWords({ id, team: id, controller: Controller.computer, personality: id % 7, relation: Relation.war, score: 6100 - id * 370, kills: id * 5, losses: id * 7, ...(id === 8 ? { alive: false, place: 9, conquests: 1 } : { conquests: id === 4 ? 2 : 0 }) }));
      Object.assign(this.#players[3]!, { [PLACE]: 10 });
    }
    if (viewer === ME) this.#players = this.#players.map((words, id) => (id === ME ? words : veiled(words)));
    this.#layGround();
    this.#settle();
    this.#timer = window.setInterval(() => this.#step(), 50);
  }

  onView(listener: (view: View) => void): () => void {
    this.#listeners.add(listener);
    this.#fresh = true;
    queueMicrotask(() => { if (this.#listeners.has(listener)) this.#publish(); });
    return () => this.#listeners.delete(listener);
  }
  close(): void { clearInterval(this.#timer); this.#listeners.clear(); }
  setSpeed(speed: number): void { this.speed.value = speed; }
  setPaused(paused: boolean): void { this.paused.value = paused; }
  raise(kind: number, x: number, y: number, a = 0, b = 0, player = ME): void { this.#events.push({ kind, player: player, a, b, x: x * UNITS_PER_TILE, y: y * UNITS_PER_TILE }); }
  finish(team: number): void { this.#winner = team; this.#publish(); }
  /** Opens land and gold as ways to win: needed, held, the team about to win and the tick at which it does, for each. */
  claim(words: readonly number[]): void { this.#claims = words; this.#publish(); }
  /** Makes it a match with nights: how dark it is now, up to 255, and the seconds until the sun sets or rises. */
  darken(gloom: number, seconds: number): void { this.#night = [gloom, this.#tick + seconds * 20]; this.#publish(); }
  /** The player's stores shrink. */
  spend(good: GoodKey, amount: number): void { this.#players[ME]![3 + GOODS.findIndex((one) => one.key === good)]! -= amount; this.#publish(); }
  /** The player's realm falls. */
  fall(place: number): void {
    const me = this.#players[ME]!;
    me[0]! &= 0xffffff;
    me[PLACE] = place;
    this.#publish();
  }
  /** The player's ruler rides out. */
  crown(): void {
    this.#ride(ME, "ruler", 45, 64);
    this.#publish();
  }
  /** `captor` takes the ruler of `player` and asks for `ransom`. */
  capture(player: number, captor: number, ransom: number): void {
    this.#ride(player, "captive", player === ME ? 62 : 46, 66);
    this.#players[player]!.splice(RULER, 3, RulerState.captive | (captor << 8) | (100 << 24), this.#players[player]![RULER + 1]!, ransom);
    this.raise(EventKind.rulerCaptured, 50, 66, captor, ransom, player);
    this.#publish();
  }
  /** For how many seconds the friends of a prisoner have held the ground. */
  rescue(player: number, seconds: number): void {
    this.#players[player]![RULER] = (this.#players[player]![RULER]! & ~0xff0000) | (seconds << 16);
    this.#publish();
  }

  async checkBuild(kind: number, x: number, y: number, rotation: number): Promise<number> {
    const [w, d] = this.#extent(kind, rotation);
    if (x < 0 || y < 0 || x + w > SIZE || y + d > SIZE) return Reject.offMap;
    for (let j = y; j < y + d; j++) for (let i = x; i < x + w; i++) if (this.#terrainAt(i, j) >= Terrain.cliff) return Reject.blockedTerrain;
    if (this.#buildings.some((one) => { const [bw, bd] = this.#extent(one.kind, one.rotation); return x < one.x + bw && one.x < x + w && y < one.y + bd && one.y < y + d; })) return Reject.occupied;
    return this.#affordable(BUILDINGS[kind]!.cost) ? Reject.ok : Reject.tooExpensive;
  }

  async inspect(id: number): Promise<Int32Array | undefined> {
    const one = this.#buildings.find((building) => building.id === id && building.owner === ME);
    if (!one) return undefined;
    const def = BUILDINGS[one.kind]!;
    const stock = def.stores ? GOODS.map(({ store }, i) => (store === def.stores ? Math.round(this.#stock()[i]! / 3) : 0)) : GOODS.map((_, i) => (i === one.good ? one.stock : 0));
    const record = Int32Array.from([one.id, one.kind, one.owner, one.hp * 10, 1000, one.workers, def.workers ?? 0, one.good, one.flags & BuildingFlag.paused ? 1 : 0, share(one.progress), one.queue.length, one.queue[0] ?? 0, share(one.queueProgress), ...one.rally, 1, ...stock, def.top ? 6 : 0, 0]);
    if (record.length !== InspectRecord.words) throw new Error("The fixture's inspect record has the wrong length");
    return record;
  }

  async send(words: readonly number[]): Promise<number> {
    this.sent.push([...words]);
    const [command, a = 0, b = 0, c = 0, d = 0, , ...ids] = words;
    const me = this.#players[ME]!;
    const own = this.#buildings.find((one) => one.id === a && one.owner === ME);
    const units = this.#units.filter((unit) => ids.includes(unit.id) && unit.owner === ME);
    switch (command) {
      case Command.move: case Command.attackMove: case Command.patrol:
        units.forEach((unit, i) => { unit.goal = { x: a + (i % 5) * 700, y: b + Math.floor(i / 5) * 700 }; unit.flags &= ~UnitFlag.holding; });
        return Reject.ok;
      case Command.stop: case Command.hold:
        for (const unit of units) { unit.goal = undefined; unit.flags = command === Command.hold ? unit.flags | UnitFlag.holding : unit.flags & ~UnitFlag.holding; }
        return Reject.ok;
      case Command.torches: for (const unit of units) unit.flags = a ? unit.flags | UnitFlag.torch : unit.flags & ~UnitFlag.torch; break;
      case Command.build: {
        const code = await this.checkBuild(a, b, c, d);
        if (code === Reject.ok) { this.#pay(BUILDINGS[a]!.cost); this.#place(a, ME, b, c, d, 0); this.raise(EventKind.buildingPlaced, b, c, a); }
        return code;
      }
      case Command.buildLine: {
        const [x0, y0, x1, y1] = [b & 0xffff, b >>> 16, c & 0xffff, c >>> 16];
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) if (await this.checkBuild(a, x, y0, 0) === Reject.ok) this.#place(a, ME, x, y0, 0, 0);
        for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) if (await this.checkBuild(a, x1, y, 0) === Reject.ok) this.#place(a, ME, x1, y, 0, 0);
        return Reject.ok;
      }
      case Command.demolish: if (own) this.#buildings.splice(this.#buildings.indexOf(own), 1); break;
      case Command.repair: if (own) own.hp = 100; break;
      case Command.toggleGate: if (own) own.flags ^= BuildingFlag.gateOpen; break;
      case Command.upgrade: if (own) own.flags |= BuildingFlag.upgraded; break;
      case Command.setPaused: if (own) own.flags = b ? own.flags | BuildingFlag.paused : own.flags & ~BuildingFlag.paused; break;
      case Command.setProduct: if (own) own.good = b; break;
      case Command.recruit:
        if (!this.#affordable(UNITS[b]!.cost)) return Reject.missingEquipment;
        this.#pay(UNITS[b]!.cost);
        own?.queue.push(...Array<number>(c).fill(b));
        break;
      case Command.cancelRecruit: own?.queue.pop(); break;
      case Command.setTax: me[87] = a; break;
      case Command.setRation: me[88] = a; break;
      case Command.trade: me[3 + a]! += b; me[3]! -= Math.round((b * GOODS[a]!.price) / 10); this.raise(EventKind.tradeDone, 48, 48, a, b); break;
      case Command.research: me[94] = a; me[95] = 0; this.#pay(TECHNOLOGIES[a]!.cost); break;
      case Command.diplomacy: this.#negotiate(a, b); break;
      case Command.surrender: this.finish(1); break;
      case Command.power:
        if (me[RULER + 3 + a]! > this.#tick) return Reject.notReady;
        me[RULER + 3 + a] = this.#tick + RULERS.powers[a]!.cooldown * 20;
        this.raise(EventKind.powerUsed, 45, 64, a, me[RULER + 1]);
        break;
      case Command.setRansom: case Command.payRansom: {
        const prisoner = this.#players[a]!;
        const percent = (prisoner[RULER]! >>> 24) || 100;
        if (command === Command.setRansom && b) { prisoner[RULER + 2] = Math.round((prisoner[RULER + 2]! / percent) * b); prisoner[RULER] = (prisoner[RULER]! & 0xffffff) | (b << 24); break; }
        if (command === Command.payRansom) me[3]! -= prisoner[RULER + 2]!;
        this.raise(EventKind.rulerFreed, 50, 66, command === Command.payRansom ? Freed.ransom : Freed.released, (prisoner[RULER]! >> 8) & 255, a);
        this.#ride(a, "ruler", 45, 64);
        break;
      }
    }
    return Reject.ok;
  }

  #negotiate(other: number, action: number): void {
    const player = this.#players[other]!;
    const offered = (player[1]! >> 16) & 255;
    const relation = action === Diplomacy.declareWar ? Relation.war : action === Diplomacy.accept ? offered : (player[1]! >> 8) & 255;
    if (action !== Diplomacy.sendTribute) player[1] = (player[1]! & 0xff0000ff) | (relation << 8);
    this.raise(EventKind.diplomacyChanged, 48, 48, other);
  }
  #stock(): number[] { return this.#players[ME]!.slice(3, 24); }
  #affordable(cost: Partial<Record<GoodKey, number>>): boolean { return Object.entries(cost).every(([key, amount]) => this.#stock()[good(key as GoodKey)]! >= amount); }
  #pay(cost: Partial<Record<GoodKey, number>>): void { for (const [key, amount] of Object.entries(cost)) this.#players[ME]![3 + good(key as GoodKey)]! -= amount; }
  #extent(kind: number, rotation: number): [number, number] { const [w, d] = BUILDINGS[kind]!.size; return rotation % 2 ? [d, w] : [w, d]; }
  #terrainAt(x: number, y: number): number { return this.#tiles[y * SIZE + x]![1]! & 255; }

  #place(kind: number, owner: number, x: number, y: number, rotation = 0, progress = 100): Building {
    const def = BUILDINGS[kind]!;
    const makes = Array.isArray(def.makes) ? def.makes[0] : def.makes;
    const made: Building = { id: this.#next++, kind, owner, x, y, rotation, hp: 100, progress, workers: def.workers ?? 0, flags: 0, fire: 0, stock: makes ? 14 : 0, good: makes ? good(makes) : 255, work: makes ? 45 : 0, queue: [], queueProgress: 0, rally: [(x + 2) * UNITS_PER_TILE, (y + 5) * UNITS_PER_TILE] };
    this.#buildings.push(made);
    return made;
  }
  #enlist(key: UnitKey, owner: number, x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) this.#units.push({ id: 10_000 + this.#next++, kind: unitKind(key), owner, x: Math.round((x + (i % 6) * 0.9) * UNITS_PER_TILE), y: Math.round((y + Math.floor(i / 6) * 0.9) * UNITS_PER_TILE), hp: 100 - ((i * 17) % 45), morale: 80 - ((i * 7) % 20), stamina: 90 - ((i * 5) % 30), level: i % 5 ? 0 : 1, anim: Anim.idle, flags: 0 });
  }

  #ride(player: number, as: "ruler" | "captive", x: number, y: number): void {
    const words = this.#players[player]!;
    const old = this.#units.findIndex((unit) => unit.id === words[RULER + 1]);
    if (old >= 0) this.#units.splice(old, 1);
    this.#enlist(as, player, x, y, 1);
    words.splice(RULER, 3, RulerState.free | (NEUTRAL << 8), this.#units.at(-1)!.id, 0);
  }

  #layGround(): void {
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const bank = 70 + Math.sin(y / 9) * 5 - y * 0.12;
      const wave = Math.sin(x * 0.31) + Math.sin(y * 0.23) + Math.sin((x + y) * 0.17);
      const terrain = Math.abs(x - bank) < 5 ? Terrain.water : Math.abs(x - bank) < 7 ? Terrain.shallow : Math.abs(x - bank) < 12 ? (wave > -0.4 ? Terrain.fertile : Terrain.grass) : x < 16 && y < 30 ? Terrain.rock : wave > 1.5 ? Terrain.dune : Terrain.sand;
      const near = Math.abs(x - bank) > 7 && Math.abs(x - bank) < 15;
      const feature = near && (x * 7 + y * 13) % 11 === 0 ? Feature.palm : terrain === Terrain.rock && (x * 5 + y * 3) % 9 === 0 ? (y < 12 ? Feature.iron : Feature.stone) : 0;
      this.#tiles.push([y * SIZE + x, terrain | ((terrain === Terrain.rock ? 3 : 0) << 8) | (feature << 16) | ((feature ? 60 : 0) << 24)]);
    }
  }

  #settle(): void {
    const put = (key: BuildingKey, x: number, y: number, owner = ME, rotation = 0): Building => this.#place(buildingKind(key), owner, x, y, rotation);
    put("keep", 42, 42);
    for (let i = 33; i <= 57; i++) for (const [x, y] of [[i, 33], [i, 57], [33, i], [57, i]] as const) {
      if ((i > 43 && i < 47 && y === 57) || i < 36 || i > 54) continue;
      put("sandstone_wall", x, y);
    }
    for (const [x, y] of [[33, 33], [55, 33], [33, 55], [55, 55]] as const) put("round_tower", x, y);
    put("gatehouse", 44, 56).flags = BuildingFlag.gateOpen;
    put("barracks", 36, 37);
    put("archery_range", 50, 37);
    put("granary", 50, 48);
    put("warehouse", 37, 48).hp = 71;
    put("market", 38, 63);
    const smith = put("blacksmith", 46, 51);
    smith.flags = BuildingFlag.noInput;
    put("house", 36, 43); put("house", 51, 43); put("house", 51, 53); put("house", 30, 63); put("house", 34, 66);
    put("well", 46, 64); put("school", 24, 60); put("embassy", 24, 52); put("windmill", 14, 62); put("bakery", 19, 67);
    put("wheat_farm", 12, 46); put("wheat_farm", 18, 46); put("orchard", 13, 53);
    put("stone_quarry", 14, 20); put("iron_mine", 9, 8).flags = BuildingFlag.noWorkers;
    put("lumber_camp", 50, 66).fire = 40;
    this.#place(buildingKind("great_tower"), ME, 24, 40, 0, 35);
    put("keep", 84, 84, 1); put("keep", 84, 8, 2);
    put("house", 30, 84, NEUTRAL); put("market", 24, 86, NEUTRAL);
    this.#enlist("spearman", ME, 42, 60, 12); this.#enlist("archer", ME, 50, 60, 9); this.#enlist("light_cavalry", ME, 34, 60, 5); this.#enlist("commander", ME, 46, 62, 1); this.#enlist("engineer", ME, 47, 66, 2); this.#enlist("villager", ME, 20, 50, 8);
    this.#enlist("swordsman", 1, 66, 74, 12); this.#enlist("battering_ram", 1, 70, 78, 2); this.#enlist("caravan", 2, 62, 24, 1);
  }

  #step(): void {
    if (this.paused.peek() || this.#winner !== 255) return;
    for (let i = 0; i < this.speed.peek(); i++) {
      this.#tick++;
      for (const unit of this.#units) this.#walk(unit);
      if (this.#tick % 4 === 0) for (const one of this.#buildings) this.#work(one);
      if (this.#tick % 20 === 0) this.#study();
    }
    this.#publish();
  }
  #walk(unit: Unit): void {
    const dx = (unit.goal?.x ?? unit.x) - unit.x;
    const dy = (unit.goal?.y ?? unit.y) - unit.y;
    const distance = Math.hypot(dx, dy);
    unit.anim = distance > 90 ? Anim.walk : Anim.idle;
    if (distance <= 90) { unit.goal = undefined; return; }
    unit.x += Math.round((dx / distance) * 90);
    unit.y += Math.round((dy / distance) * 90);
  }
  #work(one: Building): void {
    if (one.progress < 100 && ++one.progress === 100) this.raise(EventKind.buildingCompleted, one.x, one.y, one.kind);
    if (!one.queue.length) return;
    one.queueProgress += 2;
    if (one.queueProgress < 100) return;
    one.queueProgress = 0;
    this.#enlist(UNITS[one.queue.shift()!]!.key, ME, one.rally[0] / UNITS_PER_TILE, one.rally[1] / UNITS_PER_TILE, 1);
  }
  #study(): void {
    const me = this.#players[ME]!;
    if (me[94]! < 0) return;
    me[95]! += share(5);
    if (me[95]! < FULL) return;
    me[93]! |= 1 << me[94]!;
    this.raise(EventKind.researchDone, 48, 48, me[94]);
    me[94] = -1;
    me[95] = 0;
  }

  #publish(): void {
    const tiles = this.#fresh ? this.#tiles : [];
    this.#fresh = false;
    const fog = new Int32Array((SIZE * SIZE) >> 4);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const distance = Math.hypot(x - 42, y - 50);
      const seen = this.viewer !== ME || distance < 44 ? Fog.visible : distance < 56 ? Fog.explored : Fog.hidden;
      fog[(y * SIZE + x) >> 4]! |= seen << (((y * SIZE + x) & 15) * 2);
    }
    const words = [
      ABI_VERSION, this.#tick, this.viewer, SIZE, this.#units.length, this.#buildings.length, 0, this.#events.length, tiles.length, fog.length, this.#players.length, Season.spring, 1 + Math.floor(this.#tick / 1200), 0, this.#winner, this.reckoning ? RECKONING_TICK : 0, ...this.#claims, ALL_MECHANICS, ...this.#night,
      ...this.#units.flatMap((u) => [u.id, u.kind | (u.owner << 8) | (u.anim << 16) | (u.flags << 24), u.x, u.y, 0, share(u.hp) | (share(u.morale) << 8) | (share(u.stamina) << 16) | (u.level << 24)]),
      ...this.#buildings.flatMap((b) => [b.id, b.kind | (b.owner << 8) | (b.rotation << 16) | (b.flags << 24), b.x | (b.y << 16), share(b.hp) | (share(b.progress) << 8) | (b.workers << 16) | (share(b.fire) << 24), b.stock | (b.good << 16) | (share(b.work) << 24)]),
      ...this.#events.flatMap((e) => [this.#tick, e.kind | (e.player << 8) | (e.a << 16), e.x, e.y, e.b]),
      ...tiles.flat(), ...fog, ...this.#players.flat(),
    ];
    this.#events = [];
    const sizes = [[ViewHeaderRecord.words, 27], [UnitRecord.words, 6], [BuildingRecord.words, 5], [EventRecord.words, 5], [TileRecord.words, 2], [PlayerRecord.words, this.#players[0]!.length]];
    if (sizes.some(([expected, used]) => expected !== used)) throw new Error("The fixture no longer matches the view records");
    const view = new View(Int32Array.from(words));
    for (const listener of this.#listeners) listener(view);
  }
}
