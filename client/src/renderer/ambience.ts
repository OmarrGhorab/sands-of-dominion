import { BUILDINGS, type BuildingKey } from "../generated/data";
import { Anim } from "../generated/interface";
import type { Mover } from "./acting";
import { instance } from "./batch";
import type { Buildings, Site } from "./buildings";
import type { FigureLibrary } from "./figure";
import { FIGURE_SIZE, Figures } from "./figures";
import { hash, mix, TILE } from "./scale";
import type { Scenery } from "./scenery";
import { Batches, type Stage } from "./stage";

/** A place to go to. */
type Spot = () => [number, number];
interface Beast extends Mover { key: string; spot: Spot; x: number; z: number; tx: number; tz: number; yaw: number; rest: number; seed: number }
/** Metres a second at which they stroll. */
const STROLL = 0.9;
/** Seconds from putting the head down to looking up again, as long as the movement takes. */
const GRAZE = 9;
const HERDS: Partial<Record<BuildingKey, readonly [string, number][]>> = { livestock_farm: [["goat", 6], ["camel", 1]], stable: [["horse", 3]] };

/** Small animals are modelled at twice their size, for the sake of their thin legs. */
const SIZES: Record<string, number> = { goat: 0.5, gazelle: 0.5 };

/** Animals of a building, wild herds, and a boat at its quay. Decoration only: nothing here comes from or reaches the game. */
export class Ambience {
  /** By building, and by tile below zero for those in the wild. */
  private readonly beasts = new Map<number, Beast[]>();
  private readonly animals: Figures;
  private grazing = 0;
  private readonly boats: Batches;

  constructor(private readonly stage: Stage, private readonly buildings: Buildings, private readonly scenery: Scenery, figures: FigureLibrary) {
    this.animals = new Figures(stage, figures);
    this.boats = new Batches(stage, stage.stillSurface);
  }

  update(seconds: number): void {
    const { rig, air, ground } = this.stage;
    this.animals.begin(this.grazing);
    this.grazing = 0;
    this.boats.begin();
    for (const id of this.beasts.keys()) if (id < 0 ? !this.scenery.game.has(~id) : !this.buildings.sites.has(id)) this.beasts.delete(id);
    for (const site of this.buildings.sites.values()) {
      const key = BUILDINGS[site.kind]!.key;
      const herd = HERDS[key];
      if (site.progress < 255 || (!herd && key !== "fishing_dock") || !rig.sees(site.cx, site.cz, 14)) continue;
      if (key === "fishing_dock") { this.boat(site, air.time.value); continue; }
      for (const [key, count] of herd!) this.tend(site.id, key, count, () => inYard(site), seconds);
    }
    for (const [tile, count] of this.scenery.game) {
      const [x, z] = [(tile % ground.size + 0.5) * TILE, (((tile / ground.size) | 0) + 0.5) * TILE];
      if (rig.sees(x, z, 6)) this.tend(~tile, "gazelle", count, () => [x + (Math.random() - 0.5) * TILE * 1.4, z + (Math.random() - 0.5) * TILE * 1.4], seconds);
    }
    this.animals.end();
    this.boats.end();
  }

  dispose(): void {
    this.animals.dispose();
    this.boats.dispose();
  }

  /** Moves and draws the `count` animals of one kind that live at `home`. */
  private tend(home: number, key: string, count: number, spot: Spot, seconds: number): void {
    const { ground } = this.stage;
    let herd = this.beasts.get(home);
    if (!herd) this.beasts.set(home, (herd = []));
    let met = 0;
    for (const beast of herd) {
      if (beast.key !== key) continue;
      // Hunted.
      if (met++ >= count) { herd.splice(herd.indexOf(beast), 1); break; }
      this.roam(beast, seconds);
      this.grazing++;
      const made = instance({ x: beast.x, y: ground.heightAt(beast.x, beast.z), z: beast.z, yaw: beast.yaw, seed: beast.seed, light: 0.7 + beast.seed * 0.6 });
      this.animals.push(key, beast, seconds, made, FIGURE_SIZE * (SIZES[key] ?? 1));
    }
    for (; met < count; met++) {
      const seed = hash(home * 31 + met, key.length);
      const [x, z] = spot();
      herd.push({ key, spot, x, z, tx: x, tz: z, yaw: seed * 6.28, anim: Anim.idle, animTime: 0, travelled: 0, gait: 0, speed: 0, rest: seed * 8, seed });
    }
  }

  private roam(beast: Beast, seconds: number): void {
    const [dx, dz] = [beast.tx - beast.x, beast.tz - beast.z];
    const distance = Math.hypot(dx, dz);
    beast.rest -= seconds;
    const walking = distance > 0.1 && beast.rest < 0;
    beast.speed = walking ? STROLL : 0;
    beast.gait = mix(beast.gait, walking ? 0.5 : 0, Math.min(1, seconds * 5));
    if (walking) {
      const step = Math.min(distance, seconds * STROLL);
      beast.x += (dx / distance) * step;
      beast.z += (dz / distance) * step;
      beast.travelled += step;
      const turn = Math.atan2(dx, dz) - beast.yaw;
      beast.yaw += (turn - Math.round(turn / (Math.PI * 2)) * Math.PI * 2) * Math.min(1, seconds * 3);
    } else if (beast.rest < 0) {
      // A look around, a mouthful of grass, or a few steps.
      const graze = beast.anim !== Anim.work && Math.random() < 0.6;
      beast.anim = graze ? Anim.work : Anim.idle;
      beast.rest = graze ? GRAZE : 2 + Math.random() * 5;
      if (!graze && Math.random() < 0.6) [beast.tx, beast.tz] = beast.spot();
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

/** Animals keep to the front yard, away from the shed at the back. */
function inYard(site: Site): [number, number] {
  const [across, along] = [(Math.random() - 0.5) * 0.7, Math.random() * 0.4];
  const [w, h] = site.rotation & 1 ? [site.h, site.w] : [site.w, site.h];
  const [lx, lz] = [across * w * TILE, along * h * TILE];
  const [s, c] = [Math.sin(site.yaw), Math.cos(site.yaw)];
  return [site.cx + lx * c + lz * s, site.cz - lx * s + lz * c];
}
