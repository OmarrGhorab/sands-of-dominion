import { Color } from "three/webgpu";
import { BUILDINGS, UNITS, type BuildingKey } from "../generated/data";
import { Anim, Fog, PlayerRecord, ViewHeaderRecord } from "../generated/interface";
import { isBeast, isPredator } from "../game/beasts";
import type { Bystander } from "../game/contract";
import { hasMechanic } from "../game/mechanics";
import { records, type View } from "../game/view";
import { instance } from "./batch";
import type { Buildings, Site } from "./buildings";
import type { ClipName, FigureLibrary } from "./figure";
import { FIGURE_SIZE, Figures } from "./figures";
import { Flock } from "./flock";
import { ANIMAL_SIZES, hash, METRES_PER_UNIT, TILE } from "./scale";
import type { Scenery } from "./scenery";
import { between, go, Soul, stay, type Life, type Spot } from "./soul";
import { Batches, type Stage } from "./stage";
import { Streets } from "./streets";
import { Townsfolk, type Surroundings } from "./townsfolk";
import type { Track, Tracks } from "./tracks";

/** Seconds from putting the head down to looking up again, as long as the movement takes. */
const GRAZE = 9;
const PECK = 3.6;
/** Who stands behind the fence of a building, and who in front of it. */
const PENS: Partial<Record<BuildingKey, readonly (readonly [string, number])[]>> = { livestock_farm: [["cow", 1], ["sheep", 2]], stable: [["horse", 2]] };
const HERDS: Partial<Record<BuildingKey, readonly (readonly [string, number])[]>> = {
  livestock_farm: [["goat", 3], ["sheep", 1], ["cow", 1], ["camel", 1]], stable: [["horse", 1]],
  market: [["donkey", 1], ["dog", 1]], hunting_lodge: [["dog", 2]], keep: [["dog", 1]], windmill: [["donkey", 1], ["hen", 2]], granary: [["hen", 3]],
};
/** Places looked at before an animal takes the one with the most room. */
const CHOICE = 6;
const DOVES = new Set<BuildingKey>(["mosque", "keep", "granary", "public_square"]);
/** People drawn at once for a full amount of particles, so that the slower settings have emptier streets. */
const PEOPLE = 90;
/** The smallest person worth drawing, in pixels. */
const SPECK = 7;
/** How near somebody has to come to a hen, in metres. */
const SCARE = 2.2;
/** Crows stay with the dead this long, in seconds. */
const MOURN = 70;
const SIDE = 16;

/** Everything that lives on the map without being in the game: townspeople, animals at the houses and in the wild, birds, and a
 * boat at its quay. Nothing here comes from or reaches the simulation but what is on screen anyway. */
export class Ambience implements Surroundings {
  readonly folk: Townsfolk;
  /** By building, and by tile below zero for those in the wild. */
  private readonly animals = new Map<number, Soul[]>();
  private readonly flocks = new Map<number, Flock>();
  private readonly figures: Figures;
  private readonly streets: Streets;
  private readonly boats: Batches;
  private readonly made = instance();
  private readonly color = new Color();
  private crowd = 0;
  private view?: View;
  private clock = 0;
  /** Everybody on foot, and those with weapons by owner, in squares of `SIDE` metres. */
  private readonly people = new Map<number, Track[]>();
  private counted = 1;
  /** Whether two players are on the same side, as the viewer knows it. */
  friendly: (owner: number) => boolean = () => false;

  constructor(private readonly stage: Stage, private readonly buildings: Buildings, private readonly scenery: Scenery, private readonly tracks: Tracks, figures: FigureLibrary) {
    this.figures = new Figures(stage, figures);
    this.boats = new Batches(stage, stage.stillSurface);
    this.streets = new Streets(stage.ground, (x, y) => buildings.at(x, y)?.kind);
    this.folk = new Townsfolk(stage, buildings, this.streets, this.figures, this);
  }

  /** Hands over the news of a view: who is happy, and what lies in the fog. */
  look(view: View): void {
    this.view = view;
  }

  /** `busy` is how many soldiers and workers were drawn in the last frame. */
  update(seconds: number, busy = 0): void {
    const { rig, air, settings } = this.stage;
    this.clock += seconds;
    this.figures.begin(this.crowd + busy);
    this.crowd = 0;
    this.boats.begin();
    if ((this.counted += seconds) > 0.4) { this.counted = 0; this.count(); }
    const tall = (1.8 * FIGURE_SIZE) / rig.metresPerPixel;
    // A battle needs the time more than the market does.
    const most = tall < SPECK ? 0 : Math.round(PEOPLE * Math.min(1.6, settings.particles) * Math.max(0.25, 1 - busy / 700));
    this.folk.update(seconds, most);
    this.crowd += this.folk.drawn;
    for (const site of this.buildings.sites.values()) {
      const key = BUILDINGS[site.kind]!.key;
      if (site.progress < 255 || !rig.sees(site.cx, site.cz, 16)) continue;
      if (key === "fishing_dock") { this.boat(site, air.time.value); continue; }
      if (most && this.visible(site.cx, site.cz)) this.yard(site, key, seconds);
    }
    if (most) { this.wild(seconds); this.mourn(); this.birds(seconds); }
    for (const id of this.animals.keys()) if (id < 0 ? !this.scenery.game.has(~id) : !this.buildings.sites.has(id)) this.animals.delete(id);
    this.figures.end();
    this.boats.end();
  }

  dispose(): void {
    this.folk.dispose();
    this.figures.dispose();
    this.boats.dispose();
  }

  /** Everybody here whom the camera sees. */
  seen(): Bystander[] {
    const { rig } = this.stage;
    const found: Bystander[] = [];
    const look = (souls: readonly Soul[]) => { for (const { key, act, x, z, fade } of souls) if (fade > 0.5 && rig.sees(x, z, 2)) found.push({ key, act, x: x / METRES_PER_UNIT, y: z / METRES_PER_UNIT }); };
    for (const souls of this.folk.everybody()) look(souls);
    for (const souls of this.animals.values()) look(souls);
    for (const flock of this.flocks.values()) look(flock.birds);
    return found;
  }

  // Surroundings ---------------------------------------------------------------------------------------------------------

  mood(owner: number): number {
    const { view } = this;
    if (view && owner === view.viewer) for (const at of records(view.players)) if (PlayerRecord.id(view.words, at) === owner) return PlayerRecord.happiness(view.words, at);
    return 60;
  }

  danger(x: number, z: number, owner: number, metres: number): boolean {
    const side = this.friendly(owner);
    return this.someone(x, z, metres, ({ kind, owner: other }) => isBeast(kind) ? isPredator(kind) : other !== owner && this.friendly(other) !== side && UNITS[kind]!.class !== "civilian" && UNITS[kind]!.class !== "support");
  }

  night(): number { return this.stage.air.night.value; }

  storm(): boolean { return this.stage.air.dust.value > 0.4; }

  visible(x: number, z: number): boolean {
    return this.view?.fogAt(this.stage.ground.tileAt((x / TILE) | 0, (z / TILE) | 0)) !== Fog.explored;
  }

  private count(): void {
    this.people.clear();
    for (const track of this.tracks.all.values()) {
      if (track.gone >= 0 || !this.stage.rig.sees(track.x, track.z, 40)) continue;
      const square = ((track.z / SIDE) | 0) * 1000 + ((track.x / SIDE) | 0);
      const list = this.people.get(square);
      if (list) list.push(track); else this.people.set(square, [track]);
    }
  }

  private someone(x: number, z: number, metres: number, like: (track: Track) => boolean): boolean {
    for (let j = ((z - metres) / SIDE) | 0; j <= (((z + metres) / SIDE) | 0); j++) for (let i = ((x - metres) / SIDE) | 0; i <= (((x + metres) / SIDE) | 0); i++) {
      for (const track of this.people.get(j * 1000 + i) ?? []) if (Math.hypot(track.x - x, track.z - z) < metres && like(track)) return true;
    }
    return false;
  }

  // Animals --------------------------------------------------------------------------------------------------------------

  private yard(site: Site, key: BuildingKey, seconds: number): void {
    let herd = this.animals.get(site.id);
    if (!herd) {
      const own = [...(HERDS[key] ?? [])];
      if (key === "house" && hash(site.id, 6) < 0.4) own.push(["hen", 3], ...(hash(site.id, 7) < 0.5 ? ([["rooster", 1]] as const) : []));
      if (key === "house" && hash(site.id, 8) < 0.2) own.push(["dog", 1]);
      const made: Soul[] = (herd = []);
      const settle = (kinds: readonly (readonly [string, number])[], place: () => Spot) => {
        for (const [kind, count] of kinds) for (let i = 0; i < count; i++) {
          const at = made.length;
          made.push(this.animal(kind, site.id * 31 + at, () => roomy(place, made, at)));
        }
      };
      settle(PENS[key] ?? [], () => inYard(site));
      settle(own, () => this.folk.yard(site, 8));
      this.animals.set(site.id, herd);
    }
    for (const animal of herd) this.show(animal, seconds);
  }

  /** Gazelles stand where there is something to hunt, and get fewer as it is hunted. Where the rules know them they are units. */
  private wild(seconds: number): void {
    if (this.view && hasMechanic(ViewHeaderRecord.options(this.view.words, 0), "wildlife")) return;
    const { ground, rig } = this.stage;
    for (const [tile, count] of this.scenery.game) {
      const [x, z] = [((tile % ground.size) + 0.5) * TILE, (Math.floor(tile / ground.size) + 0.5) * TILE];
      if (!rig.sees(x, z, 6)) continue;
      let herd = this.animals.get(~tile);
      if (!herd) this.animals.set(~tile, (herd = []));
      while (herd.length < count) herd.push(this.animal("gazelle", ~tile * 31 + herd.length, () => [x + between(-1.4, 1.4), z + between(-1.4, 1.4)]));
      herd.length = count;
      for (const animal of herd) this.show(animal, seconds);
    }
  }

  private animal(key: string, number: number, spot: () => Spot): Soul {
    const shy = key === "hen" || key === "rooster";
    const life = key === "dog" ? () => prowl(spot) : shy ? () => peck(spot) : () => graze(spot);
    const flight = (self: Soul) => (this.someone(self.x, self.z, SCARE, (track) => track.gait > 0.4) ? bolt(self) : undefined);
    const soul = new Soul(key, hash(number, key.length), ANIMAL_SIZES[key] ?? 1, ...spot(), life, shy ? flight : undefined);
    soul.fade = 1;
    return soul;
  }

  private show(soul: Soul, seconds: number): void {
    soul.update(seconds);
    if (!this.stage.rig.sees(soul.x, soul.z, 5)) return;
    const { made } = this;
    made.x = soul.x; made.z = soul.z; made.yaw = soul.yaw;
    made.y = this.stage.ground.heightAt(soul.x, soul.z) + soul.lift;
    made.seed = soul.seed;
    made.fade = soul.fade;
    made.light = 0.75 + soul.seed * 0.5;
    made.red = this.color.r; made.green = this.color.g; made.blue = this.color.b;
    this.crowd += soul.size < 0.45 ? 0.3 : 1;
    this.figures.push(soul.key, soul, seconds, made, FIGURE_SIZE * soul.size);
  }

  // Birds ----------------------------------------------------------------------------------------------------------------

  private birds(seconds: number): void {
    const { rig, settings } = this.stage;
    for (const site of this.buildings.sites.values()) {
      if (!DOVES.has(BUILDINGS[site.kind]!.key) || site.progress < 255 || this.flocks.has(site.id) || !rig.sees(site.cx, site.cz, 20)) continue;
      const at = this.folk.door(site, 5.5, between(-3, 3));
      if (this.streets.freeAt(at)) this.flocks.set(site.id, new Flock("dove", at, Math.round(7 * Math.min(1, settings.particles)), ANIMAL_SIZES["dove"]!));
    }
    for (const [id, flock] of this.flocks) {
      if (flock.over || (id > 0 && !this.buildings.sites.has(id))) { this.flocks.delete(id); continue; }
      const [x, z] = flock.at;
      if (!rig.sees(x, z, 25)) continue;
      flock.update(seconds, this.someone(x, z, 4, (track) => track.gait > 0.3));
      for (const bird of flock.birds) this.show(bird, seconds);
    }
  }

  /** Where several have fallen, crows gather. */
  private mourn(): void {
    for (const track of this.tracks.all.values()) {
      if (track.anim !== Anim.die || isBeast(track.kind) || track.gone < 0 || track.gone > 0.2 || hash(track.id, 2) > 0.34) continue;
      const near = [...this.flocks.values()].some((flock) => flock.key === "crow" && Math.hypot(flock.at[0] - track.x, flock.at[1] - track.z) < 22);
      if (!near && this.flocks.size < 24) this.flocks.set(-track.id, new Flock("crow", [track.x, track.z], 5, ANIMAL_SIZES["crow"]!, MOURN));
    }
  }

  private boat(site: Site, time: number): void {
    const { ground } = this.stage;
    // Moored in the nearest deep water off one end of the quay.
    for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      const x = site.cx + dx * (site.w * TILE * 0.5 + 3);
      const z = site.cz + dz * (site.h * TILE * 0.5 + 3);
      const level = ground.waterAt(x, z);
      if (level - ground.heightAt(x, z) < 0.8) continue;
      this.boats.get("boat").push(instance({ x, y: level + Math.sin(time * 1.1) * 0.05, z, yaw: site.yaw + Math.PI / 2 + Math.sin(time * 0.3) * 0.06, roll: Math.sin(time * 0.9) * 0.03, seed: hash(site.id) }));
      return;
    }
  }
}

/** Of a few places the one farthest from everybody else, so that a herd does not stand in itself. */
function roomy(place: () => Spot, herd: readonly Soul[], self: number): Spot {
  let best = place();
  let most = -1;
  for (let i = 0; i < CHOICE; i++) {
    const spot = i ? place() : best;
    const room = herd.reduce((least, other, at) => (at === self ? least : Math.min(least, Math.hypot(other.x - spot[0], other.z - spot[1]))), Infinity);
    if (room > most) { most = room; best = spot; }
  }
  return best;
}

/** Animals keep to the front yard, away from the shed at the back. */
function inYard(site: Site): Spot {
  const [across, along] = [(Math.random() - 0.5) * 0.7, Math.random() * 0.4];
  const [w, h] = site.rotation & 1 ? [site.h, site.w] : [site.w, site.h];
  const [lx, lz] = [across * w * TILE, along * h * TILE];
  const [s, c] = [Math.sin(site.yaw), Math.cos(site.yaw)];
  return [site.cx + lx * c + lz * s, site.cz - lx * s + lz * c];
}

// Lives ------------------------------------------------------------------------------------------------------------------

/** A look around, a mouthful of grass, a few steps, and a rest at times. */
function* graze(spot: () => Spot): Life {
  yield stay(between(0, 8));
  for (;;) {
    const roll = Math.random();
    if (roll < 0.5) yield stay(GRAZE, "work");
    else if (roll < 0.62) yield stay(between(15, 40), "sit");
    else if (roll < 0.85) yield go(spot(), 0.9);
    else yield stay(between(2, 6));
  }
}

function* peck(spot: () => Spot): Life {
  for (;;) {
    for (let i = 0; i < 3; i++) yield stay(PECK, "work");
    yield stay(between(1, 3));
    yield go(spot(), 0.5);
  }
}

/** Out of the way, wings up. */
function* bolt(self: Soul): Life {
  const way = between(0, Math.PI * 2);
  yield go([self.x + Math.sin(way) * 3, self.z + Math.cos(way) * 3], 2.6);
  yield stay(between(1, 2));
}

/** Dogs sniff at everything, sleep in the sun, and are suddenly in a hurry. */
function* prowl(spot: () => Spot): Life {
  const acts: (ClipName | undefined)[] = ["work", undefined, "sit"];
  for (;;) {
    yield go(spot(), Math.random() < 0.3 ? 4.2 : 1.3);
    const act = acts[(Math.random() * acts.length) | 0];
    yield stay(act === "sit" ? between(12, 30) : act ? GRAZE : between(1, 4), act);
  }
}
