import { Color } from "three/webgpu";
import { GOODS, UNITS, type GoodKey } from "../generated/data";
import { Anim, UnitFlag } from "../generated/interface";
import { instance, type Batch } from "./batch";
import type { Model } from "./model";
import { teamColor } from "./palette";
import { clamp, hash } from "./scale";
import { loadShape, standIn } from "./standins";
import { Batches, type Stage } from "./stage";
import { presence, type Track, type Tracks } from "./tracks";

/** Below this zoom a soldier is a few pixels tall, and the simple shape looks the same. */
const FAR_ZOOM = 0.55;
type Load = Parameters<typeof loadShape>[0];
const LOADS: Partial<Record<GoodKey, Load>> = { wood: "logs", stone: "blocks", iron: "blocks", water: "jar", wheat: "sack", flour: "sack" };
const load = (good: number): Load => LOADS[GOODS[good]?.key ?? "wheat"] ?? (GOODS[good]?.store === "armory" ? "gear" : "sack");

export class Units {
  /** How many were drawn in the last frame. */
  drawn = 0;
  private readonly near: Batches;
  private readonly far: Batches;
  private readonly loads: Batches;
  private readonly made = instance();
  private readonly color = new Color();

  constructor(private readonly stage: Stage, private readonly tracks: Tracks) {
    this.near = new Batches(stage, stage.unitSurface);
    this.far = new Batches(stage, stage.unitSurface);
    this.loads = new Batches(stage, stage.stillSurface, false);
  }

  /** Refills every batch with the units on screen. Returns them for the layers that mark units. */
  update(): Track[] {
    const { rig, settings } = this.stage;
    const shown: Track[] = [];
    for (const batches of [this.near, this.far, this.loads]) batches.begin();
    const far = rig.currentZoom < FAR_ZOOM;
    const made = this.made;
    for (const track of this.tracks.all.values()) {
      if (!rig.sees(track.x, track.z, 5)) continue;
      const def = UNITS[track.kind]!;
      shown.push(track);
      const dying = track.anim === Anim.die;
      const fall = dying ? clamp(track.animTime / 0.55, 0, 1) : 0;
      const here = presence(track);
      made.x = track.x; made.z = track.z; made.yaw = track.yaw;
      made.y = track.y - (track.gone >= 0 && dying ? (1 - here) * 0.5 : 0);
      made.a = dying ? Anim.idle : track.anim;
      made.b = dying ? 0 : track.gait;
      made.c = track.travelled;
      made.d = track.animTime;
      teamColor(track.owner, settings.colorblind, this.color);
      made.red = this.color.r; made.green = this.color.g; made.blue = this.color.b;
      made.glow = clamp(1 - track.hurt / 0.18, 0, 1) * 0.8 + (track.flags & UnitFlag.burning ? 0.7 : 0);
      made.seed = hash(track.id);
      made.pitch = this.slope(track) - fall * fall * (def.class === "siege" ? 0.25 : 1.5);
      made.roll = dying ? fall * (made.seed - 0.5) * 0.6 : 0;
      made.fade = track.gone >= 0 || track.age < 1 ? here : 1;
      made.sx = made.sy = made.sz = 1;
      made.light = track.flags & UnitFlag.stealth ? 0.6 : 0.94 + made.seed * 0.14;
      const batch: Batch = far ? this.far.get(def.key, () => farShape(def.key)) : this.near.get(def.key === "villager" && track.id & 1 ? "villager_b" : def.key);
      batch.push(made);
      if (track.carrying && !far && def.class === "civilian" && def.key !== "caravan") this.carry(track);
    }
    for (const batches of [this.near, this.far, this.loads]) batches.end();
    this.drawn = shown.length;
    return shown;
  }

  dispose(): void {
    for (const batches of [this.near, this.far, this.loads]) batches.dispose();
  }

  private carry(track: Track): void {
    const made = this.made;
    const kind = load(track.carrying);
    const shoulder = kind === "logs" || kind === "gear";
    const bob = Math.abs(Math.sin(track.travelled * 4.4 + made.seed * 6.28)) * track.gait * 0.045;
    const [side, ahead, up] = shoulder ? [-0.2, 0, 1.44] : [0, 0.36, 1.02];
    const [s, c] = [Math.sin(track.yaw), Math.cos(track.yaw)];
    const loaded = instance({ x: track.x + side * c + ahead * s, y: track.y + up + bob, z: track.z - side * s + ahead * c, yaw: track.yaw, fade: made.fade, seed: made.seed });
    this.loads.get(kind, () => loadShape(kind)).push(loaded);
  }

  /** Mounts and engines lean with the ground; people stay upright. */
  private slope(track: Track): number {
    const def = UNITS[track.kind]!;
    if ((def.class !== "cavalry" && def.class !== "siege") || track.flags & UnitFlag.onWall) return 0;
    const { ground } = this.stage;
    const [s, c] = [Math.sin(track.yaw), Math.cos(track.yaw)];
    return -Math.atan((ground.heightAt(track.x + s, track.z + c) - ground.heightAt(track.x - s, track.z - c)) / 2);
  }
}

const farShapes = new Map<string, Model>();
function farShape(key: string): Model {
  const made = farShapes.get(key) ?? standIn(key);
  farShapes.set(key, made);
  return made;
}
