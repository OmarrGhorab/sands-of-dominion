import { Color } from "three/webgpu";
import { GOODS, NIGHT, UNITS, type GoodKey } from "../generated/data";
import { Anim, UnitFlag } from "../generated/interface";
import { instance, type Batch } from "./batch";
import type { Mover } from "./acting";
import type { Model } from "./model";
import type { ClipName, FigureLibrary } from "./figure";
import { FIGURE_SIZE, Figures } from "./figures";
import { teamColor } from "./palette";
import { ANIMAL_SIZES, clamp, hash, TILE } from "./scale";
import { loadShape, standIn } from "./standins";
import { Batches, type Stage } from "./stage";
import { presence, type Track, type Tracks } from "./tracks";

type Idler = Track & Pick<Mover, "act">;
/** Below this zoom a soldier is a few pixels tall, and the simple shape looks the same. */
const FAR_ZOOM = 0.55;
/** How far a torch lights the ground, in metres: a little farther than the rules say, because light ends softly. */
const TORCHLIGHT = NIGHT.light_torch * TILE * 1.25;
type Load = Parameters<typeof loadShape>[0];
const LOADS: Partial<Record<GoodKey, Load>> = { wood: "logs", stone: "blocks", iron: "blocks", water: "jar", wheat: "sack", flour: "sack" };
const load = (good: number): Load => LOADS[GOODS[good]?.key ?? "wheat"] ?? (GOODS[good]?.store === "armory" ? "gear" : "sack");

export class Units {
  /** How many were drawn in the last frame. */
  drawn = 0;
  private readonly near: Batches;
  private readonly far: Batches;
  private readonly loads: Batches;
  private readonly figures: Figures;
  private readonly made = instance();
  private readonly color = new Color();

  /** What somebody without work is doing, and where they look meanwhile. Comes from the life around the keep. */
  company: (track: Track) => { act: ClipName; yaw: number } | undefined = () => undefined;

  constructor(private readonly stage: Stage, private readonly tracks: Tracks, library: FigureLibrary) {
    this.figures = new Figures(stage, library);
    this.near = new Batches(stage, stage.unitSurface);
    this.far = new Batches(stage, stage.unitSurface);
    this.loads = new Batches(stage, stage.stillSurface, false);
  }

  /** Refills every batch with the units on screen. Returns them for the layers that mark units. */
  update(seconds: number): Track[] {
    const { rig, settings, air, firelight } = this.stage;
    const torches = air.torches > 0.1;
    const shown: Track[] = [];
    for (const batches of [this.near, this.far, this.loads]) batches.begin();
    this.figures.begin(this.drawn);
    const far = rig.currentZoom < FAR_ZOOM;
    const made = this.made;
    for (const track of this.tracks.all.values()) {
      const torch = torches && (track.flags & UnitFlag.torch) !== 0 && track.gone < 0;
      if (torch && rig.sees(track.x, track.z, TORCHLIGHT)) firelight.at(track.x, track.z, TORCHLIGHT, track.id);
      if (!rig.sees(track.x, track.z, 5)) continue;
      const def = UNITS[track.kind]!;
      shown.push(track);
      const dying = track.anim === Anim.die;
      const here = presence(track);
      made.x = track.x; made.z = track.z; made.yaw = track.yaw;
      made.y = track.y - (track.gone >= 0 && dying ? (1 - here) * 0.5 : 0);
      teamColor(track.owner, settings.colorblind, this.color);
      made.red = this.color.r; made.green = this.color.g; made.blue = this.color.b;
      made.glow = clamp(1 - track.hurt / 0.18, 0, 1) * 0.07;
      made.seed = hash(track.id);
      if (track.flags & UnitFlag.burning) this.burn(track, def.class === "cavalry" ? 1.5 : 1);
      made.pitch = this.slope(track);
      made.roll = 0;
      made.fade = track.gone >= 0 || track.age < 1 ? here : 1;
      made.light = track.flags & UnitFlag.stealth ? 0.6 : 0.94 + made.seed * 0.14;
      if (def.key === "villager") this.idle(track);
      if (this.figures.push(def.key, track, seconds, made, FIGURE_SIZE * (ANIMAL_SIZES[def.key] ?? 1), torch)) {
        if (track.carrying && !far && def.class === "civilian") this.carry(track);
        continue;
      }
      // An animal is better missing for a moment than a box.
      if (def.class === "beast") continue;
      // Engines of war, and everybody whose figure has not arrived yet.
      if (torch) this.stage.flames.push(track.x + Math.cos(track.yaw) * 0.5, track.y + 2.6, track.z - Math.sin(track.yaw) * 0.5, [0, 0, 0], 1.6, made.seed);
      const fall = dying ? clamp(track.animTime / 0.55, 0, 1) ** 2 : 0;
      made.a = dying ? Anim.idle : track.anim;
      made.b = dying ? 0 : track.gait;
      made.c = track.travelled;
      made.d = track.animTime;
      made.pitch -= fall * (def.class === "siege" ? 0.25 : 1.5);
      const engine = def.class === "siege";
      made.sx = made.sy = made.sz = engine ? 1 : FIGURE_SIZE;
      const batch: Batch = far || !engine ? this.far.get(def.key, () => farShape(def.key)) : this.near.get(def.key);
      batch.push(made);
    }
    for (const batches of [this.near, this.far, this.loads]) batches.end();
    this.figures.end();
    this.drawn = shown.length;
    return shown;
  }

  dispose(): void {
    for (const batches of [this.near, this.far, this.loads]) batches.dispose();
    this.figures.dispose();
  }

  /** Clothes on fire, in a few places. `tall` is for riders. */
  private burn(track: Track, tall: number): void {
    const back = Math.min(track.speed, 4) * -0.3;
    this.stage.firelight.at(track.x, track.z, NIGHT.light_flame * TILE, track.id);
    for (let i = 0; i < 3; i++) {
      const turn = track.yaw + hash(track.id, i) * Math.PI * 2;
      const height = (0.55 + i * 0.42) * tall * FIGURE_SIZE;
      this.stage.flames.push(
        track.x + Math.sin(turn) * 0.2 * tall, track.y + height, track.z + Math.cos(turn) * 0.2 * tall,
        [Math.sin(track.yaw) * back, 0, Math.cos(track.yaw) * back], 1.1 + hash(track.id, i + 5) * 0.8, hash(track.id, i + 9),
      );
    }
  }

  private idle(track: Idler): void {
    const company = this.company(track);
    track.act = company?.act;
    if (company) this.made.yaw = company.yaw;
  }

  /** What a villager brings home lies on the right shoulder. */
  private carry(track: Track): void {
    const { made } = this;
    const kind = load(track.carrying);
    const bob = Math.abs(Math.sin(track.travelled * 2.6)) * track.gait * 0.05;
    const [side, ahead, up] = [-0.25 * FIGURE_SIZE, 0, 1.5 * FIGURE_SIZE];
    const [s, c] = [Math.sin(track.yaw), Math.cos(track.yaw)];
    const loaded = instance({ x: track.x + side * c + ahead * s, y: track.y + up + bob, z: track.z - side * s + ahead * c, yaw: track.yaw, fade: made.fade, seed: made.seed });
    this.loads.get(kind, () => loadShape(kind)).push(loaded);
  }

  /** Mounts and engines lean with the ground; people stay upright. */
  private slope(track: Track): number {
    const def = UNITS[track.kind]!;
    if ((def.class !== "cavalry" && def.class !== "siege" && def.class !== "beast" && def.key !== "caravan") || track.flags & UnitFlag.onWall) return 0;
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
