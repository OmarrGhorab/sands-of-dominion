import { BUILDINGS, type BuildingKey } from "../generated/data";
import { instance } from "./batch";
import type { Buildings, Site } from "./buildings";
import { hash, mix, TILE } from "./scale";
import { Batches, type Stage } from "./stage";

interface Beast { key: string; site: Site; x: number; z: number; tx: number; tz: number; yaw: number; walked: number; gait: number; rest: number; seed: number; scale: number }
const HERDS: Partial<Record<BuildingKey, readonly [string, number][]>> = { livestock_farm: [["goat", 6], ["camel", 1]], stable: [["horse", 3]] };

/** Animals that belong to a building and a boat at its quay. Decoration only: nothing here comes from or reaches the game. */
export class Ambience {
  private readonly beasts = new Map<number, Beast[]>();
  private readonly animals: Batches;
  private readonly boats: Batches;

  constructor(private readonly stage: Stage, private readonly buildings: Buildings) {
    this.animals = new Batches(stage, stage.unitSurface);
    this.boats = new Batches(stage, stage.stillSurface);
  }

  update(seconds: number): void {
    const { rig, ground, air } = this.stage;
    this.animals.begin();
    this.boats.begin();
    for (const id of this.beasts.keys()) if (!this.buildings.sites.has(id)) this.beasts.delete(id);
    for (const site of this.buildings.sites.values()) {
      const key = BUILDINGS[site.kind]!.key;
      const herd = HERDS[key];
      if (site.progress < 255 || (!herd && key !== "fishing_dock") || !rig.sees(site.cx, site.cz, 14)) continue;
      if (key === "fishing_dock") { this.boat(site, air.time.value); continue; }
      let beasts = this.beasts.get(site.id);
      if (!beasts) this.beasts.set(site.id, (beasts = this.settle(site, herd!)));
      for (const beast of beasts) {
        this.roam(beast, seconds);
        this.animals.get(beast.key).push(instance({
          x: beast.x, y: ground.heightAt(beast.x, beast.z), z: beast.z, yaw: beast.yaw, a: 0, b: beast.gait, c: beast.walked, d: air.time.value + beast.seed * 20, seed: beast.seed,
          sx: beast.scale, sy: beast.scale, sz: beast.scale, light: 0.75 + beast.seed * 0.6,
        }));
      }
    }
    this.animals.end();
    this.boats.end();
  }

  dispose(): void {
    this.animals.dispose();
    this.boats.dispose();
  }

  private settle(site: Site, herd: readonly [string, number][]): Beast[] {
    return herd.flatMap(([key, count]) => Array.from({ length: count }, (_, i) => {
      const seed = hash(site.id * 31 + i, key.length);
      const [x, z] = this.spot(site);
      return { key, site, x, z, tx: x, tz: z, yaw: seed * 6.28, walked: 0, gait: 0, rest: seed * 8, seed, scale: 0.9 + seed * 0.15 };
    }));
  }

  /** Animals keep to the front yard, away from the shed at the back. */
  private spot(site: Site): [number, number] {
    const [across, along] = [(Math.random() - 0.5) * 0.7, Math.random() * 0.4];
    const [w, h] = site.rotation & 1 ? [site.h, site.w] : [site.w, site.h];
    const [lx, lz] = [across * w * TILE, along * h * TILE];
    const [s, c] = [Math.sin(site.yaw), Math.cos(site.yaw)];
    return [site.cx + lx * c + lz * s, site.cz - lx * s + lz * c];
  }

  private roam(beast: Beast, seconds: number): void {
    const [dx, dz] = [beast.tx - beast.x, beast.tz - beast.z];
    const distance = Math.hypot(dx, dz);
    beast.rest -= seconds;
    const walking = distance > 0.1 && beast.rest < 0;
    beast.gait = mix(beast.gait, walking ? 0.5 : 0, Math.min(1, seconds * 5));
    if (walking) {
      const step = Math.min(distance, seconds * 0.6);
      beast.x += (dx / distance) * step;
      beast.z += (dz / distance) * step;
      beast.walked += step;
      const turn = Math.atan2(dx, dz) - beast.yaw;
      beast.yaw += (turn - Math.round(turn / (Math.PI * 2)) * Math.PI * 2) * Math.min(1, seconds * 3);
    } else if (beast.rest < 0) {
      beast.rest = 3 + Math.random() * 9;
      [beast.tx, beast.tz] = this.spot(beast.site);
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
