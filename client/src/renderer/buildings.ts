import { Color } from "three/webgpu";
import { BUILDINGS, NIGHT, type BuildingKey, type Role } from "../generated/data";
import { BuildingFlag, BuildingRecord, Fog, NEUTRAL } from "../generated/interface";
import { records, type View } from "../game/view";
import { instance } from "./batch";
import { coarse } from "./coarse";
import { debrisOf, type Debris } from "./debris";
import type { Particles } from "./effects";
import { fireAt, smokeAt, dustRing } from "./emitters";
import { teamColor } from "./palette";
import { clamp, hash, mix, TILE, yawOfRotation } from "./scale";
import { cropShape } from "./crops";
import { Batches, type Stage } from "./stage";
import { footprint, hasEdges, openSides, yawOfSide } from "./walls";

export interface Site {
  id: number; kind: number; owner: number; rotation: number; flags: number; x: number; y: number;
  hp: number; progress: number; workers: number; fire: number; stock: number; good: number; work: number;
  /** Size in tiles as it stands. */
  w: number; h: number;
  /** Center in metres. */
  cx: number; cy: number; cz: number;
  yaw: number;
  spin: number; pace: number;
  hurt: number;
  seen: number;
}

interface Ruin { site: Site; age: number; away: number }

const COLLAPSE = 1.3;
const RUBBLE_SECONDS = 60;
/** Key of a building's `Building.hp` at full health. */
const FULL = 255;
const SMOKING = new Set<BuildingKey>(["bakery", "blacksmith", "armor_workshop", "weapon_workshop", "tavern", "siege_workshop"]);
/** Buildings whose fire anchors are lamps and braziers, lit without anything burning down. Ovens and forges burn while they work. */
const LIT = new Set<BuildingKey>(["shrine", "treasury", "military_academy", "barracks", "tunnel"]);
/** Roles whose people light no fire outside. */
const UNLIT = new Set<string | undefined>(["wall", "stairs", "trench", "canal", "farm", "gather", "water", "pitch", "spikes", "postern"]);
const STRONG: Partial<Record<string, number>> = { keep: NIGHT.light_keep, gate: NIGHT.light_gate, tower: NIGHT.light_tower };
/** How tall a torch on a stand is, next to the one in the library. */
const STAND = 0.8;
const SPINNING = new Set<BuildingKey>(["windmill"]);
/** Burned out or used up, they leave nothing to fall down. */
const FLAT = new Set<Role>(["pitch", "spikes"]);

const working = (site: Site): boolean => site.workers > 0 && !(site.flags & (BuildingFlag.paused | BuildingFlag.noInput));
/** Where a point of the model is in the world. */
function placeOn(site: Site, at: readonly [number, number, number]): [number, number, number] {
  const [s, c] = [Math.sin(site.yaw), Math.cos(site.yaw)];
  return [site.cx + at[0] * c + at[2] * s, site.cy + at[1], site.cz - at[0] * s + at[2] * c];
}

export class Buildings {
  readonly sites = new Map<number, Site>();
  drawn = 0;
  /** Whether the sun ever sets here, so that torches stand ready. */
  nights = false;
  private readonly fine: Batches;
  private readonly far: Batches;
  /** The set that the current zoom calls for. */
  private batches: Batches;
  private readonly crops: Batches;
  private readonly byTile = new Map<number, Site>();
  private readonly ruins: Ruin[] = [];
  private readonly color = new Color();
  private stamp = 0;
  private dirty = true;
  private smoke = 0;

  constructor(private readonly stage: Stage, private readonly particles: Particles, private readonly debris: Debris) {
    this.fine = this.batches = new Batches(stage, stage.stillSurface);
    this.far = new Batches(stage, stage.stillSurface, true, 0, coarse);
    this.crops = new Batches(stage, stage.stillSurface);
  }

  /** Takes over a view. Returns true when the set of occupied tiles changed. */
  apply(view: View): boolean {
    const first = this.stamp++ === 0;
    const words = view.words;
    let moved = false;
    for (const at of records(view.buildings)) {
      const id = BuildingRecord.id(words, at);
      let site = this.sites.get(id);
      const hp = BuildingRecord.hp(words, at);
      const kind = BuildingRecord.kind(words, at);
      // What passed for a wall turns out to be a hidden gate.
      if (site && site.kind !== kind) { this.occupy(site, false); site = undefined; }
      if (!site) {
        const rotation = BuildingRecord.rotation(words, at);
        const [w, h] = footprint(kind, rotation);
        const x = BuildingRecord.x(words, at);
        const y = BuildingRecord.y(words, at);
        site = {
          id, kind, rotation, x, y, w, h, cx: (x + w / 2) * TILE, cz: (y + h / 2) * TILE, cy: 0, yaw: yawOfRotation(rotation),
          owner: 0, flags: 0, hp, progress: 0, workers: 0, fire: 0, stock: 0, good: 0, work: 0, spin: hash(id) * 6, pace: 0, hurt: 99, seen: 0,
        };
        this.sites.set(id, site);
        this.occupy(site, true);
        moved = true;
      }
      const before = site.hp + site.progress * 256 + site.flags * 65536 + site.work * 16777216 + site.fire * 4294967296 + site.owner * 1099511627776;
      if (hp < site.hp) site.hurt = 0;
      site.owner = BuildingRecord.owner(words, at);
      site.flags = BuildingRecord.flags(words, at);
      site.hp = hp;
      site.progress = BuildingRecord.progress(words, at);
      site.workers = BuildingRecord.workers(words, at);
      site.fire = BuildingRecord.fire(words, at);
      site.stock = BuildingRecord.stock(words, at);
      site.good = BuildingRecord.good(words, at);
      site.work = BuildingRecord.work(words, at);
      site.seen = this.stamp;
      if (before !== site.hp + site.progress * 256 + site.flags * 65536 + site.work * 16777216 + site.fire * 4294967296 + site.owner * 1099511627776) this.dirty = true;
    }
    for (const site of this.sites.values()) {
      if (site.seen === this.stamp) continue;
      this.sites.delete(site.id);
      this.occupy(site, false);
      moved = true;
      // A site nobody watches just disappears from memory; one in sight comes down.
      if (!first && !FLAT.has(BUILDINGS[site.kind]!.role) && view.fogAt(site.y * view.size + site.x) === Fog.visible) this.collapse(site);
    }
    this.dirty ||= moved;
    return moved;
  }

  at(x: number, y: number): Site | undefined {
    return this.byTile.get(y * this.stage.ground.size + x);
  }

  *tiles(): Generator<number> {
    yield* this.byTile.keys();
  }

  heightOf(site: Site): number {
    return this.stage.library.get(BUILDINGS[site.kind]!.key).height;
  }

  /** Ground under the buildings moved. */
  reseat(): void {
    for (const site of this.sites.values()) this.seat(site);
    this.dirty = true;
  }

  update(seconds: number): void {
    let lively = this.ruins.length > 0;
    for (const site of this.sites.values()) {
      const key = BUILDINGS[site.kind]!.key;
      site.hurt += seconds;
      if (SPINNING.has(key)) {
        const running = site.progress === 255 && !(site.flags & (BuildingFlag.paused | BuildingFlag.noWorkers | BuildingFlag.noInput));
        site.pace = mix(site.pace, running ? 1 : 0.12, Math.min(1, seconds));
        site.spin += seconds * site.pace * 0.85 * this.stage.air.wind.value;
        if (this.stage.rig.sees(site.cx, site.cz, 20)) lively = true;
      }
      // A gate takes a moment to rise or fall. Other buildings keep their pace unused.
      if (BUILDINGS[site.kind]!.role === "gate") {
        const open = site.flags & BuildingFlag.gateOpen ? 1 : 0;
        if (site.pace !== open) { site.pace = clamp(site.pace + Math.sign(open - site.pace) * seconds * 0.8, 0, 1); lively = true; }
      }
    }
    this.light();
    this.emit(seconds);
    for (const ruin of this.ruins) ruin.age += seconds;
    while (this.ruins[0] && this.ruins[0].age > RUBBLE_SECONDS) this.ruins.shift();
    if (this.dirty || lively || this.stage.rig.moved) this.fill();
    this.dirty = false;
  }

  dispose(): void {
    this.fine.dispose();
    this.far.dispose();
    this.crops.dispose();
  }

  private occupy(site: Site, present: boolean): void {
    for (let y = site.y; y < site.y + site.h; y++) for (let x = site.x; x < site.x + site.w; x++) {
      const tile = y * this.stage.ground.size + x;
      if (present) this.byTile.set(tile, site);
      else if (this.byTile.get(tile) === site) this.byTile.delete(tile);
    }
    if (present) this.seat(site);
  }

  private seat(site: Site): void {
    let low = Infinity;
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]] as const) low = Math.min(low, this.stage.ground.heightAt(site.cx + dx * (site.w - 0.4), site.cz + dz * (site.h - 0.4)));
    const shore = BUILDINGS[site.kind]!.shore ?? false;
    site.cy = shore ? this.stage.ground.topAt(site.cx, site.cz) : low;
  }

  private collapse(site: Site): void {
    const turn = hash(site.id, 5) * Math.PI * 2;
    this.ruins.push({ site, age: 0, away: turn });
    const height = this.heightOf(site);
    dustRing(this.particles, site.cx, site.cy, site.cz, Math.max(site.w, site.h) * TILE * 0.5, this.stage.settings.particles);
    debrisOf(this.debris, site, height, this.stage.settings.particles);
  }

  private fill(): void {
    const { rig, settings, library } = this.stage;
    this.batches = rig.currentZoom < settings.simpler ? this.far : this.fine;
    for (const batches of [this.fine, this.far, this.crops]) batches.begin();
    this.drawn = 0;
    for (const site of this.sites.values()) {
      const def = BUILDINGS[site.kind]!;
      if (!rig.sees(site.cx, site.cz, Math.max(site.w, site.h) * 1.5 + 14)) continue;
      this.drawn++;
      teamColor(site.owner === NEUTRAL ? 255 : site.owner, settings.colorblind, this.color);
      const model = library.get(def.key);
      const done = site.progress / 255;
      const farm = def.role === "farm";
      const made = instance({
        x: site.cx, y: site.cy, z: site.cz, yaw: site.yaw,
        a: done >= 1 ? 1e4 : site.cy + 0.05 + model.height * done,
        b: def.role === "gate" ? site.pace : farm ? site.work / 255 : 1,
        c: done < 1 ? 0 : clamp(1 - site.hp / FULL, 0, 1), d: site.spin,
        red: this.color.r, green: this.color.g, blue: this.color.b,
        glow: site.fire / 255, seed: hash(site.id),
      });
      // A hair of overlap closes the seams between wall tiles.
      if (hasEdges(site.kind)) made.sx = made.sz = 1.004;
      this.batches.get(def.key).push(made);
      if (hasEdges(site.kind)) {
        const open = openSides(site.kind, site.x, site.y, (x, y) => this.at(x, y)?.kind);
        for (let side = 0; side < 4; side++) if (open & (1 << side)) this.batches.get(`${def.key}_edge`).push({ ...made, yaw: yawOfSide(side) });
      }
      if (this.nights) for (const [x, y, z] of this.stands(site)) this.batches.get("torch").push(instance({ x, y, z, sx: STAND, sy: STAND, sz: STAND, seed: hash(site.id) }));
      if (done < 1) this.scaffold(site, model.height, done);
      else if (def.key === "wheat_farm" && !model.materials.has("wheat")) this.field(site);
      else if (def.key === "orchard" && !model.materials.has("foliage")) this.trees(site);
    }
    for (const ruin of this.ruins) this.ruin(ruin);
    for (const batches of [this.fine, this.far, this.crops]) batches.end();
  }

  private scaffold(site: Site, height: number, done: number): void {
    const levels = Math.max(1, Math.ceil((height * Math.min(1, done + 0.25)) / 2.4));
    const batch = this.batches.get("scaffold");
    const tall = Math.max(0.8, this.stage.library.get("scaffold").height);
    for (let level = 0; level < Math.min(levels, 5); level++) {
      batch.push(instance({ x: site.cx, y: site.cy + level * 2.4, z: site.cz, sx: (site.w * TILE + 0.5) / 2, sz: (site.h * TILE + 0.5) / 2, sy: 2.4 / tall, seed: hash(site.id, level) }));
    }
  }

  private field(site: Site): void {
    const batch = this.crops.get("crop", cropShape);
    for (let y = 0; y < site.h; y++) for (let x = 0; x < site.w; x++) {
      const seed = hash(site.x + x, site.y + y);
      const px = (site.x + x + 0.5) * TILE;
      const pz = (site.y + y + 0.5) * TILE;
      batch.push(instance({ x: px, y: this.stage.ground.heightAt(px, pz), z: pz, yaw: Math.floor(seed * 4) * (Math.PI / 2), b: site.work / 255, seed, sy: 0.9 + seed * 0.25, light: 0.92 + seed * 0.16 }));
    }
  }

  private trees(site: Site): void {
    for (let y = 0; y < site.h; y++) for (let x = 0; x < site.w; x++) {
      const seed = hash(site.x + x, site.y + y);
      const px = (site.x + x + 0.5) * TILE;
      const pz = (site.y + y + 0.5) * TILE;
      this.crops.get("fruit_tree").push(instance({ x: px, y: this.stage.ground.heightAt(px, pz), z: pz, yaw: seed * 6, seed, sx: 0.8, sy: 0.7 + seed * 0.2, sz: 0.8 }));
    }
  }

  /** A falling building, then the rubble it leaves. */
  private ruin({ site, age, away }: Ruin): void {
    const def = BUILDINGS[site.kind]!;
    const t = clamp(age / COLLAPSE, 0, 1);
    const height = this.heightOf(site);
    const small = site.w === 1 && site.h === 1;
    if (t < 1) {
      const angle = t * t * (small ? 1.5 : 0.16);
      // Small pieces tip over around their foot, large ones sink into their own dust.
      const [dx, dz] = [Math.sin(away), Math.cos(away)];
      const hinge = small ? 1 : site.w * 0.4;
      this.batches.get(def.key).push(instance({
        x: site.cx + dx * hinge * (1 - Math.cos(angle)), y: site.cy - t * t * (small ? 0.5 : height * 0.9) + Math.sin(angle) * hinge * 0.2, z: site.cz + dz * hinge * (1 - Math.cos(angle)),
        yaw: small ? site.yaw : site.yaw + t * 0.05, pitch: small ? angle * dz : angle * (away > Math.PI ? 1 : -1), roll: small ? -angle * dx : angle * 0.6,
        c: 1, seed: hash(site.id), fade: 1 - clamp((t - 0.75) * 4, 0, 1), light: 0.9,
      }));
    }
    const rise = clamp((age - COLLAPSE * 0.5) / 0.5, 0, 1);
    const sink = clamp((age - RUBBLE_SECONDS + 6) / 6, 0, 1);
    if (rise === 0) return;
    for (let y = 0; y < site.h; y++) for (let x = 0; x < site.w; x++) {
      const seed = hash(site.id + x, y);
      const size = (0.75 + seed * 0.5) * rise;
      this.batches.get(seed > 0.45 ? "rubble_large" : "rubble_small").push(instance({
        x: (site.x + x + 0.3 + seed * 0.4) * TILE, y: site.cy - sink * 1.4 - 0.05, z: (site.y + y + 0.3 + hash(y, site.id + x) * 0.4) * TILE, yaw: seed * 6.28, sx: size, sy: size, sz: size, seed,
      }));
    }
  }

  /** Where torches stand around a building and on its roof: two beside a gate, one at a door. */
  private stands(site: Site): [number, number, number][] {
    const { role } = BUILDINGS[site.kind]!;
    if (site.progress < 255 || UNLIT.has(role) || (role === "tower" && site.owner === NEUTRAL)) return [];
    const [w, h] = site.rotation & 1 ? [site.h, site.w] : [site.w, site.h];
    const [x, z] = [(w * TILE) / 2, (h * TILE) / 2 + 0.3];
    const places: [number, number, number][] = role === "gate" ? [[-x, 0, z], [x, 0, z], [-x, 0, -z], [x, 0, -z]] : role === "keep" ? [[-x, 0, z], [x, 0, z], [-x, 0, -z], [x, 0, -z]] : [[x * 0.6, 0, z]];
    return places.map((at) => placeOn(site, at));
  }

  /** Flames in braziers and hearths, and at night the light that fires throw on the land. */
  private light(): void {
    const { rig, library, flames, firelight, air } = this.stage;
    if (air.night.value > 0) for (const site of this.sites.values()) {
      const burning = site.fire > 30;
      const reach = (burning ? NIGHT.light_fire : site.progress < 255 || UNLIT.has(BUILDINGS[site.kind]!.role) ? 0 : STRONG[BUILDINGS[site.kind]!.role ?? ""] ?? NIGHT.light_building) * TILE;
      if (!reach || !rig.sees(site.cx, site.cz, reach)) continue;
      const stands = burning ? [] : this.stands(site);
      if (burning || stands.length) firelight.at(site.cx, site.cz, reach * 1.2, site.id);
      stands.forEach(([x, y, z], i) => flames.push(x, y + 2.15 * STAND, z, [0, 0, 0], 1.9 * Math.min(1, air.night.value * 4), hash(site.id * 8 + i, 4)));
    }
    for (const site of this.sites.values()) {
      const { key } = BUILDINGS[site.kind]!;
      if (!(LIT.has(key) || (SMOKING.has(key) && working(site))) || site.progress < 255 || site.fire > 0 || !rig.sees(site.cx, site.cz, 12)) continue;
      library.get(key).info.anchors?.fire?.forEach((at, i) => { flames.push(...placeOn(site, at), [0, 0, 0], 2.2, hash(site.id * 8 + i)); });
    }
  }

  /** Chimneys, and fires with their smoke. */
  private emit(seconds: number): void {
    const { rig, settings } = this.stage;
    this.smoke += seconds * settings.particles;
    if (this.smoke < 0.09) return;
    const beats = this.smoke;
    this.smoke = 0;
    for (const site of this.sites.values()) {
      if (site.progress < 255 || !rig.sees(site.cx, site.cz, 12)) continue;
      const def = BUILDINGS[site.kind]!;
      const { anchors } = this.stage.library.get(def.key).info;
      if (SMOKING.has(def.key) && working(site)) {
        for (const at of anchors?.smoke ?? []) if (Math.random() < beats * 6) smokeAt(this.particles, ...placeOn(site, at), 1);
      }
      if (site.fire > 0) {
        const heat = site.fire / 255;
        const spots = anchors?.fire?.length ? anchors.fire : ([[0, this.heightOf(site) * 0.8, 0]] as const);
        for (const at of spots) if (Math.random() < beats * (4 + heat * 7)) fireAt(this.particles, ...placeOn(site, at), heat, site.w);
      }
    }
  }
}
