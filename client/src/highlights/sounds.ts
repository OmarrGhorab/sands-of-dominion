import type { Recorded } from "../audio/samples.ts";
import { records, type View } from "../game/view.ts";
import { UNITS } from "../generated/data.ts";
import { Anim, EventKind, EventRecord, ProjectileKind, ProjectileRecord, TICKS_PER_SECOND, UnitRecord, UNITS_PER_TILE, ViewHeaderRecord, WEATHER } from "../generated/interface.ts";
import { secondAt, type Shot } from "./plan.ts";

/** One sound of the clip: when, which, how loud, from which side (-1 to 1) and how fast it is played. */
export interface Noise { at: number; name: Recorded; loudness: number; pan: number; pace: number }
/** A sound that lies under a cut. */
export interface Bed { from: number; to: number; name: Recorded; loudness: number }

const PER_UNIT = 2 / UNITS_PER_TILE;
/** At this many metres a sound has half its loudness. */
const HALF = 16;
/** The same sound again so soon is only noise. */
const CROWDED = 0.07;
/** A fighter strikes about this often a second. */
const BLOWS = 0.8;

const NEWS: Partial<Record<number, Recorded>> = { [EventKind.buildingDestroyed]: "collapse", [EventKind.wallBreached]: "collapse", [EventKind.fireStarted]: "ignite", [EventKind.unitDied]: "cry" };
const IMPACTS: Partial<Record<number, Recorded>> = { 1: "pick", [ProjectileKind.fireArrow]: "arrowHit", [ProjectileKind.boulder]: "boulder", [ProjectileKind.oil]: "ignite" };
/** Loudness of its own, where it is not 1. */
const LEVEL: Partial<Record<Recorded, number>> = { pick: 0.4, arrow: 0.5, arrowHit: 0.5, hooves: 0.6, cry: 0.7, collapse: 1.3, boulder: 1.2 };

/** Always the same number from 0 to 1 for the same two. */
const chance = (a: number, b: number): number => { const mixed = Math.imul(a ^ Math.imul(b, 0x9e3779b1), 0x85ebca6b); return ((mixed ^ (mixed >>> 13)) >>> 0) / 2 ** 32; };

/** What a microphone beside the lens would hear. `tick` is the world tick of the moment. */
export function listen(views: readonly View[], tick: number, shots: readonly Shot[]): { noises: Noise[]; beds: Bed[] } {
  const noises: Noise[] = [];
  const beds: Bed[] = [];
  const last = new Map<Recorded, number>();
  for (const shot of shots) {
    const [start, end] = [shot.clock[0]![1], shot.clock.at(-1)![1]];
    const seen = new Set<number>();
    let crowd = 0;
    let scenes = 0;
    let weather = 0;
    views.forEach((view, i) => {
      const now = (view.tick - tick) / TICKS_PER_SECOND;
      if (now < start || now > end) return;
      const { words } = view;
      const second = secondAt(shot, now);
      const next = secondAt(shot, Math.min(end, now + 0.1));
      // Time stretched by more than a little is heard as well: everything gets deeper.
      const pace = Math.min(1, 0.1 / Math.max(0.1, next - second) + 0.25);
      const { eye, look } = shot.pose((second - shot.from) / (shot.to - shot.from));
      const ahead = Math.hypot(look[0] - eye[0], look[2] - eye[2]);
      const side = [-(look[2] - eye[2]) / ahead, (look[0] - eye[0]) / ahead] as const;
      const add = (name: Recorded, x: number, y: number, key: number): void => {
        const way = [x * PER_UNIT - eye[0], y * PER_UNIT - eye[2]] as const;
        const far = Math.hypot(...way, eye[1] - look[1]);
        const loudness = (LEVEL[name] ?? 1) / (1 + (far / HALF) ** 1.5);
        // Within one view everything happens at once, which it did not.
        const at = second + chance(key, view.tick) * (next - second);
        if (loudness < 0.04 || at - (last.get(name) ?? -1) < CROWDED) return;
        last.set(name, at);
        noises.push({ at, name, loudness: Math.min(1, loudness), pan: Math.max(-0.8, Math.min(0.8, (way[0] * side[0] + way[1] * side[1]) / Math.max(4, far))), pace });
      };
      for (const at of records(view.events)) {
        const kind = EventRecord.kind(words, at);
        const a = EventRecord.a(words, at);
        const name = kind === EventKind.impact ? IMPACTS[a] : kind === EventKind.unitDied && UNITS[a & 255]?.class === "siege" ? undefined : NEWS[kind];
        if (name) add(name, EventRecord.x(words, at), EventRecord.y(words, at), EventRecord.b(words, at));
      }
      scenes++;
      weather = ViewHeaderRecord.weather(words, 0);
      for (const at of records(view.units)) {
        const anim = UnitRecord.anim(words, at);
        const id = UnitRecord.id(words, at);
        const def = UNITS[UnitRecord.kind(words, at)]!;
        const dice = chance(id, view.tick * 7 + 1);
        const [x, y] = [UnitRecord.x(words, at), UnitRecord.y(words, at)];
        if (anim === Anim.attack || anim === Anim.shoot) crowd += 1 / (1 + (Math.hypot(x * PER_UNIT - eye[0], y * PER_UNIT - eye[2]) / 40) ** 2);
        if (anim === Anim.attack && dice < BLOWS / 10) add(def.class === "siege" ? "boulder" : dice < BLOWS / 14 ? "swordClash" : "shieldHit", x, y, id);
        else if (anim === Anim.shoot && def.class === "siege" && dice < 0.03) add("catapult", x, y, id);
        else if (anim === Anim.walk && def.class === "cavalry" && dice < 0.06) add("hooves", x, y, id);
      }
      for (const at of records(view.projectiles)) {
        const id = ProjectileRecord.id(words, at);
        if (!seen.has(id) && i > 0) add("arrow", ProjectileRecord.fromX(words, at), ProjectileRecord.fromY(words, at), id);
        seen.add(id);
      }
    });
    const bed = (name: Recorded, loudness: number): void => { if (loudness > 0.05) beds.push({ from: shot.from, to: shot.to, name, loudness }); };
    bed("battle", Math.min(0.7, crowd / Math.max(1, scenes) / 12));
    bed("wind", 0.3);
    if (WEATHER[weather] === "rain" || WEATHER[weather] === "sandstorm") bed(WEATHER[weather] as Recorded, 0.5);
  }
  return { noises: noises.sort((one, two) => one.at - two.at), beds };
}
