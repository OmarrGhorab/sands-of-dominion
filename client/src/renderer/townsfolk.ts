import { Color, CylinderGeometry, IcosahedronGeometry, Matrix4 } from "three/webgpu";
import { BUILDINGS, type BuildingKey } from "../generated/data";
import { Anim } from "../generated/interface";
import { instance, type Instance } from "./batch";
import type { Buildings, Site } from "./buildings";
import type { ClipName } from "./figure";
import { FIGURE_SIZE, type Figures } from "./figures";
import { ModelBuilder, type Model } from "./model";
import { teamColor } from "./palette";
import { hash, TILE } from "./scale";
import { between, go, Soul, stay, type Life, type Spot } from "./soul";
import { Batches, type Stage } from "./stage";
import type { Streets } from "./streets";
import { shortTurn, type Track } from "./tracks";

/** Seconds of a show, and of the applause at its end. */
const SHOW = 19;
const APPLAUSE = 4;
/** How far people go for water or bread, in metres. */
const ERRAND = 60;
/** Somebody this close to enemy soldiers runs for the nearest door, in metres. */
const DANGER = 26;
/** Below this happiness nobody plays, and above the other one people dance to the drum. */
const GLUM = 35;
const MERRY = 65;
/** Where the evening is long, for everybody but the children. */
const AWAKE: ReadonlySet<BuildingKey> = new Set(["tavern", "keep"]);
/** Who does not live in a house of their own, per building. */
type Cast = (folk: Townsfolk, site: Site) => Soul[];

/** What the town knows about the rest of the picture. */
export interface Surroundings {
  /** How happy the people of a player are, 0 to 100. */
  mood(owner: number): number;
  /** Whether enemies of `owner` with weapons are this close. */
  danger(x: number, z: number, owner: number, metres: number): boolean;
  /** How dark it is, from 0 by day to 1. */
  night(): number;
  /** Whether sand flies so thick that nobody stays outside. */
  storm(): boolean;
}

/** Everybody in a castle who is not a unit: families at their doors, women at the well, merchants, children, entertainers and their
 * audience, and the fire by the keep. They walk real streets and run from real soldiers, but the game does not know them. */
export class Townsfolk {
  private readonly homes = new Map<number, { souls: Soul[]; site: Site }>();
  private readonly props: Batches;
  private readonly color = new Color();
  private readonly made = instance();
  /** Keeps and where their fires burn. */
  private readonly fires = new Map<number, Spot>();
  private clock = 0;
  drawn = 0;

  constructor(private readonly stage: Stage, private readonly buildings: Buildings, private readonly streets: Streets, private readonly figures: Figures, private readonly around: Surroundings) {
    this.props = new Batches(stage, stage.stillSurface);
  }

  /** Lives and draws for `seconds`. No more than `most` are out at a time. */
  update(seconds: number, most: number): void {
    const { rig } = this.stage;
    this.clock += seconds;
    this.props.begin();
    for (const id of this.homes.keys()) if (!this.buildings.sites.has(id)) { this.homes.delete(id); this.fires.delete(id); }
    this.drawn = 0;
    for (const site of this.buildings.sites.values()) {
      const cast = CAST[BUILDINGS[site.kind]!.key];
      if (!cast || site.progress < 255) continue;
      const near = rig.sees(site.cx, site.cz, 30);
      let home = this.homes.get(site.id);
      if (!home && near) this.homes.set(site.id, (home = { site, souls: cast(this, site) }));
      if (!home) continue;
      home.site = site;
      if (BUILDINGS[site.kind]!.key === "keep") this.fire(site);
      for (const soul of home.souls) {
        if (this.drawn >= most) break;
        // Those out of sight wait where they are.
        if (!near && !rig.sees(soul.x, soul.z, 12)) continue;
        this.live(soul, site, seconds);
      }
    }
    this.props.end();
  }

  dispose(): void {
    this.props.dispose();
  }

  *everybody(): Iterable<readonly Soul[]> {
    for (const { souls } of this.homes.values()) yield souls;
  }

  /** A peasant without work who stands by the fire sits down at it. */
  company(track: Track): { act: ClipName; yaw: number } | undefined {
    if (track.anim !== Anim.idle || track.gait > 0.15) return undefined;
    for (const [id, at] of this.fires) {
      const [dx, dz] = [at[0] - track.x, at[1] - track.z];
      const far = Math.hypot(dx, dz);
      if (this.buildings.sites.get(id)?.owner !== track.owner || far > 7) continue;
      const yaw = track.yaw + shortTurn(Math.atan2(dx, dz) - track.yaw);
      return { act: hash(track.id, 3) < 0.7 ? "sit" : "talk", yaw };
    }
    return undefined;
  }

  private live(soul: Soul, site: Site, seconds: number): void {
    soul.update(seconds, this.streets.route);
    if (soul.fade <= 0 || !this.stage.rig.sees(soul.x, soul.z, 4)) return;
    const { made } = this;
    made.x = soul.x; made.z = soul.z; made.yaw = soul.yaw;
    made.y = this.stage.ground.heightAt(soul.x, soul.z);
    teamColor(site.owner, this.stage.settings.colorblind, this.color);
    made.red = this.color.r; made.green = this.color.g; made.blue = this.color.b;
    made.seed = soul.seed;
    made.fade = soul.fade;
    made.light = 0.94 + soul.seed * 0.14;
    this.drawn++;
    if (!this.figures.push(soul.key, soul, seconds, made, FIGURE_SIZE * soul.size)) return;
    if (soul.key === "juggler" && soul.act === "work") this.balls(soul, made);
  }

  free(at: Spot): boolean {
    return this.streets.freeAt(at);
  }

  // Places ---------------------------------------------------------------------------------------------------------------

  /** In front of the door, `out` metres from the wall and `aside` to its left. */
  door(site: Site, out = 1, aside = 0): Spot {
    const deep = (site.rotation & 1 ? site.w : site.h) * TILE * 0.5 + out;
    const [s, c] = [Math.sin(site.yaw), Math.cos(site.yaw)];
    return [site.cx + aside * c + deep * s, site.cz - aside * s + deep * c];
  }

  /** Somewhere free in front of a house, or at the door when there is no room. */
  yard(site: Site, out = 5): Spot {
    for (let i = 0; i < 6; i++) {
      const spot = this.door(site, between(1, out), between(-out, out));
      if (this.streets.freeAt(spot)) return spot;
    }
    return this.door(site);
  }

  /** The nearest finished building of one of these kinds that belongs to the same player. */
  nearest(site: Site, ...kinds: BuildingKey[]): Site | undefined {
    let found: Site | undefined;
    let best = ERRAND;
    for (const other of this.buildings.sites.values()) {
      if (other.owner !== site.owner || other.progress < 255 || other.id === site.id || !kinds.includes(BUILDINGS[other.kind]!.key)) continue;
      const far = Math.hypot(other.cx - site.cx, other.cz - site.cz);
      if (far < best) { best = far; found = other; }
    }
    return found;
  }

  /** A free spot beside a building, on the side that faces `from`. */
  beside(site: Site, from: Spot): Spot {
    const angle = Math.atan2(from[0] - site.cx, from[1] - site.cz);
    for (const off of [0, 0.5, -0.5, 1.1, -1.1, 1.8, -1.8, 2.6]) {
      const a = angle + off + between(-0.15, 0.15);
      const reach = 1 / Math.max(Math.abs(Math.sin(a)) / (site.w * TILE * 0.5 + 0.7), Math.abs(Math.cos(a)) / (site.h * TILE * 0.5 + 0.7));
      const spot: Spot = [site.cx + Math.sin(a) * reach, site.cz + Math.cos(a) * reach];
      if (this.streets.freeAt(spot)) return spot;
    }
    return this.door(site);
  }

  // Lives ----------------------------------------------------------------------------------------------------------------

  /** Somebody who lives at `site`, runs home from enemies and from a sandstorm, and sleeps at night. */
  person(key: string, site: Site, number: number, life: (self: Soul) => Life, at: Spot = this.yard(site)): Soul {
    const seed = hash(site.id * 17 + number, 5);
    const sleepy = key === "child" || !AWAKE.has(BUILDINGS[site.kind]!.key);
    // Not everybody goes to bed and gets up at the same time.
    const late = () => this.around.storm() || (sleepy && this.around.night() > 0.25 + seed * 0.5);
    return new Soul(key, seed, 1, at[0], at[1], (self) => (late() ? this.indoors(site, late) : life(self)), (self) => {
      const flees = this.around.danger(self.x, self.z, site.owner, DANGER);
      if (!flees && !late()) return undefined;
      return self.fade > 0 ? this.home(site, late, flees ? 3.4 : this.around.storm() ? 2.4 : 1.3) : this.indoors(site, late);
    });
  }

  /** From soldiers as fast as the legs carry, in the evening at leisure. */
  private *home(site: Site, late: () => boolean, pace: number): Life {
    yield go(this.door(site, 0.6), pace);
    yield* this.indoors(site, late);
  }

  /** Not out again before the soldiers, the night and the storm are gone. */
  private *indoors(site: Site, late: () => boolean): Life {
    do yield { seconds: between(3, 6), hidden: true }; while (late() || this.around.danger(...this.door(site), site.owner, DANGER * 1.3));
  }

  /** To the well for water or to the market for bread, a word with whoever is there, and home again. */
  *errand(self: Soul, site: Site): Life {
    for (;;) {
      yield stay(between(1, 5));
      const bread = (self.seed * 7.3) % 1 > 0.5;
      const goal = bread ? this.nearest(site, "market", "bakery", "granary") : this.nearest(site, "well", "cistern");
      if (goal) {
        const spot = this.beside(goal, [self.x, self.z]);
        const center: Spot = [goal.cx, goal.cz];
        yield go(spot, 1.25, "carry");
        yield stay(between(4, 7), "work", center);
        if (Math.random() < 0.5) yield stay(between(4, 9), "talk", center);
        yield go(this.door(site, 0.6), 1.15, "carry");
      } else {
        yield go(this.yard(site), 1.1);
        yield stay(between(5, 10), Math.random() < 0.5 ? "talk" : "work");
        yield go(this.door(site, 0.6), 1.1);
      }
      yield { seconds: between(6, 18), hidden: true };
    }
  }

  /** Races around the house, and is out of breath now and then. The second child runs after the first. */
  *play(site: Site, friend?: Soul): Life {
    for (;;) {
      if (this.around.mood(site.owner) < GLUM) { yield go(this.door(site, 0.9, between(-1.5, 1.5)), 0.9); yield stay(between(8, 16), "sit"); continue; }
      for (let i = 0; i < 4; i++) yield go(friend ? [friend.x, friend.z] : this.yard(site, 7), between(2.6, 3.4));
      yield stay(between(1.5, 3), "cheer", friend && [friend.x, friend.z]);
      yield stay(between(2, 6), Math.random() < 0.4 ? "sit" : undefined);
    }
  }

  /** Sits in front of the house and tells whoever passes how it used to be. */
  *elder(site: Site): Life {
    const seat = this.door(site, 1, between(-1.6, 1.6));
    const street = this.door(site, 9);
    for (;;) {
      yield go(seat, 0.8);
      yield stay(between(20, 45), "sit", street);
      yield stay(between(4, 8), "talk", street);
      yield go(this.yard(site, 6), 0.75);
      yield stay(between(3, 7));
    }
  }

  /** Praises the goods, and steps from one end of the stalls to the other. */
  *trade(site: Site): Life {
    for (let side = 1; ; side = -side) {
      yield go(this.door(site, 0.9, side * 1.6), 0.9);
      yield stay(between(8, 16), "talk", this.door(site, 6, side * 1.6));
      yield stay(between(2, 4), undefined, this.door(site, 6));
    }
  }

  /** Looks at everything, bargains, and goes home with a full or an empty basket. */
  *shop(site: Site): Life {
    for (;;) {
      for (let i = 0; i < 3; i++) {
        const aside = between(-3, 3);
        yield go(this.door(site, between(2, 3), aside), 1.1);
        yield stay(between(4, 9), Math.random() < 0.6 ? "talk" : undefined, this.door(site, 0.5, aside));
      }
      yield go(this.yard(site, 8), 1.1);
      yield stay(between(2, 5));
    }
  }

  /** Whether the show in front of a building is on, and not yet at its end. */
  private playing(site: Site): boolean {
    return (this.clock + site.id * 7) % SHOW < SHOW - APPLAUSE;
  }

  /** Juggles or drums as long as people are in the mood for it. */
  *perform(site: Site, at: Spot): Life {
    const crowd = this.door(site, 9);
    yield go(at, 1.2);
    for (;;) {
      if (this.around.mood(site.owner) < GLUM) yield stay(5, "sit", crowd);
      else yield stay(0.7, this.playing(site) ? "work" : undefined, crowd);
    }
  }

  /** Sits or stands around a show, and claps at its end. */
  *watch(self: Soul, site: Site, seat: Spot, show: Spot): Life {
    yield go(seat, 1.2);
    const sits = self.seed < 0.6;
    for (;;) {
      const mood = this.around.mood(site.owner);
      const clap = !this.playing(site) && mood >= GLUM;
      yield stay(between(0.6, 1.2), clap ? "cheer" : sits ? "sit" : mood > MERRY && self.seed > 0.8 ? "cheer" : undefined, show);
    }
  }

  /** A show in front of a building, `aside` from its middle, and its audience in a half circle. */
  show(site: Site, out: number, aside: number, performers: readonly string[], audience: readonly string[]): Soul[] {
    const stage = this.door(site, out, aside);
    const souls = performers.map((key, i) => {
      const at = this.door(site, out, aside + (i - (performers.length - 1) / 2) * 2.4);
      return this.person(key, site, 40 + i, () => this.perform(site, at), at);
    });
    audience.forEach((key, i) => {
      const a = site.yaw + (i / Math.max(1, audience.length - 1) - 0.5) * 2.3;
      const reach = 3.6 + hash(site.id, i) * 1.2;
      const seat: Spot = [stage[0] + Math.sin(a) * reach, stage[1] + Math.cos(a) * reach];
      if (this.streets.freeAt(seat)) souls.push(this.person(key, site, 50 + i, (self) => this.watch(self, site, seat, stage), seat));
    });
    return souls;
  }

  // Fire and toys --------------------------------------------------------------------------------------------------------

  /** Where the fire of a keep burns: off its front corner, or at the other one when somebody has built there. */
  hearth(site: Site): Spot | undefined {
    for (const side of [1, -1]) {
      const wide = (site.rotation & 1 ? site.h : site.w) * TILE * 0.5;
      const spot = this.door(site, 3.2, side * (wide - 0.5));
      if (this.streets.freeAt(spot)) return spot;
    }
    return undefined;
  }

  private fire(site: Site): void {
    const at = this.hearth(site);
    if (!at) { this.fires.delete(site.id); return; }
    this.fires.set(site.id, at);
    if (!this.stage.rig.sees(at[0], at[1], 4)) return;
    const y = this.stage.ground.heightAt(...at);
    this.props.get("hearth", hearthShape).push(instance({ x: at[0], y, z: at[1], seed: hash(site.id) }));
    for (let i = 0; i < 4; i++) this.stage.flames.push(at[0] + Math.sin(i * 2.1) * 0.16, y + 0.18, at[1] + Math.cos(i * 2.1) * 0.16, [0, 0, 0], 1.5 + hash(i, site.id) * 0.8, hash(site.id, i + 3));
  }

  /** Three balls in the air, thrown from hand to hand in a figure of eight. */
  private balls(soul: Soul, { x, y, z }: Instance): void {
    const [s, c] = [Math.sin(soul.yaw), Math.cos(soul.yaw)];
    for (let i = 0; i < 3; i++) {
      const t = ((this.clock / 0.7 + i / 3) * 1.5) % 2;
      const [u, side] = t < 1 ? [t, 1] : [t - 1, -1];
      const across = side * (0.5 - u) * 0.5 * FIGURE_SIZE;
      const up = (1.12 + 4 * u * (1 - u) * 0.75) * FIGURE_SIZE;
      const ahead = 0.4 * FIGURE_SIZE;
      const [red, green, blue] = [[0.6, 0.06, 0.03], [0.75, 0.45, 0.05], [0.05, 0.25, 0.4]][i]!;
      this.props.get("ball", ballShape).push(instance({ x: x + across * c + ahead * s, y: y + up, z: z - across * s + ahead * c, red: red!, green: green!, blue: blue!, sx: 0.085, sy: 0.085, sz: 0.085, fade: soul.fade }));
    }
  }
}

const has = (site: Site, what: number, share: number): boolean => hash(site.id, what) < share;
const pair = (folk: Townsfolk, site: Site): Soul[] => {
  const first = folk.person("child", site, 1, () => folk.play(site));
  return has(site, 2, 0.6) ? [first, folk.person("child", site, 2, () => folk.play(site, first))] : [first];
};

const CAST: Partial<Record<BuildingKey, Cast>> = {
  house: (folk, site) => [
    ...(has(site, 1, 0.75) ? [folk.person("woman", site, 0, (self) => folk.errand(self, site))] : []),
    ...(has(site, 3, 0.5) ? pair(folk, site) : []),
    ...(has(site, 4, 0.25) ? [folk.person("elder", site, 3, () => folk.elder(site))] : []),
  ],
  market: (folk, site) => [
    folk.person("merchant", site, 0, () => folk.trade(site)),
    ...["villager", "woman", "villager"].map((key, i) => folk.person(key, site, i + 1, () => folk.shop(site))),
  ],
  school: pair,
  public_square: (folk, site) => folk.show(site, 2.2, 0, ["musician", "juggler"], ["villager", "woman", "child", "elder", "villager", "woman"]),
  tavern: (folk, site) => folk.show(site, 1.6, 1.6, ["musician"], ["villager", "villager", "child", "villager"]),
  garden: (folk, site) => [folk.person("elder", site, 0, () => folk.elder(site)), ...pair(folk, site)],
  mosque: (folk, site) => [folk.person("elder", site, 0, () => folk.elder(site)), folk.person("villager", site, 1, () => folk.shop(site))],
  keep: (folk, site) => {
    const fire = folk.hearth(site);
    if (!fire) return [];
    const seat = (angle: number, far: number): Spot => [fire[0] + Math.sin(site.yaw + angle) * far, fire[1] + Math.cos(site.yaw + angle) * far];
    return ([["elder", 0.4, 2], ["child", -0.9, 1.9], ["villager", 1.7, 2.1]] as const).flatMap(([key, angle, far], i) => {
      const at = seat(angle, far);
      return folk.free(at) ? [folk.person(key, site, i, () => sitBy(fire, at), at)] : [];
    });
  },
};

/** Warm feet and old stories. */
function* sitBy(fire: Spot, seat: Spot): Life {
  for (;;) {
    yield go(seat, 0.9);
    yield stay(between(20, 40), "sit", fire);
    if (Math.random() < 0.4) yield stay(between(4, 9), "talk", fire);
  }
}

/** A ring of stones with three logs leaning on each other. */
function hearthShape(): Model {
  const shape = new ModelBuilder();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    shape.add(new IcosahedronGeometry(0.14 + (i % 3) * 0.02, 0), i % 2 ? "stone_dark" : "rock", "", new Matrix4().makeTranslation(Math.sin(a) * 0.55, 0.06, Math.cos(a) * 0.55));
  }
  for (let i = 0; i < 5; i++) {
    const lean = new Matrix4().makeRotationY((i / 5) * Math.PI * 2).multiply(new Matrix4().makeTranslation(0, 0.17, 0.17)).multiply(new Matrix4().makeRotationX(-0.95));
    shape.add(new CylinderGeometry(0.045, 0.06, 0.62, 6), "trunk", "", lean);
  }
  return shape.build();
}

function ballShape(): Model {
  return new ModelBuilder().add(new IcosahedronGeometry(1, 2), "team").build();
}
