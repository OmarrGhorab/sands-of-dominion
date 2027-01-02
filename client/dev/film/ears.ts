import type { Camera } from "three/webgpu";
import { Vector3 } from "three/webgpu";
import { records, type View } from "../../src/game/view";
import { UNITS } from "../../src/generated/data";
import { Anim, EventKind, EventRecord, ProjectileKind, ProjectileRecord, UnitRecord } from "../../src/generated/interface";
import { METRES_PER_UNIT } from "../../src/renderer/scale";

/** One thing that made a noise: when in the shot, what, how far from the lens in metres and where between left (-1) and right. */
export type Noise = readonly [at: number, what: string, far: number, pan: number];

const NEWS: Partial<Record<number, string>> = { [EventKind.buildingDestroyed]: "collapse", [EventKind.wallBreached]: "collapse", [EventKind.fireStarted]: "ignite", [EventKind.impact]: "impact", [EventKind.unitDied]: "fall" };

/** Listens to the world while it is filmed, so that every blow in the picture can get its sound at the right moment. */
export class Ears {
  readonly heard: Noise[] = [];
  private readonly doing = new Map<number, number>();
  private readonly shots = new Set<number>();
  private first = true;

  constructor(private readonly lens: Camera) {}

  listen(view: View, at: number): void {
    const { words } = view;
    const side = new Vector3().setFromMatrixColumn(this.lens.matrixWorld, 0);
    const note = (what: string, x: number, y: number): void => {
      const away = new Vector3(x * METRES_PER_UNIT, 1, y * METRES_PER_UNIT).sub(this.lens.position);
      const far = away.length();
      if (far < 140) this.heard.push([round(at), what, round(far), round(away.dot(side) / far)]);
    };
    for (const event of records(view.events)) {
      const what = NEWS[EventRecord.kind(words, event)];
      if (what) note(what, EventRecord.x(words, event), EventRecord.y(words, event));
    }
    for (const unit of records(view.units)) {
      const id = UnitRecord.id(words, unit);
      const anim = UnitRecord.anim(words, unit);
      if (!this.first && this.doing.get(id) !== anim && (anim === Anim.attack || anim === Anim.shoot)) {
        const { class: kind } = UNITS[UnitRecord.kind(words, unit)]!;
        note(anim === Anim.attack ? "blow" : kind === "siege" ? "engine" : "bow", UnitRecord.x(words, unit), UnitRecord.y(words, unit));
      }
      this.doing.set(id, anim);
    }
    for (const shot of records(view.projectiles)) {
      const id = ProjectileRecord.id(words, shot);
      if (this.shots.has(id)) continue;
      this.shots.add(id);
      if (!this.first) note(ProjectileRecord.kind(words, shot) === ProjectileKind.boulder ? "boulder" : "arrow", ProjectileRecord.toX(words, shot), ProjectileRecord.toY(words, shot));
    }
    this.first = false;
  }
}
const round = (value: number): number => Math.round(value * 100) / 100;
