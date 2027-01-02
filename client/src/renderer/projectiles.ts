import { NIGHT } from "../generated/data";
import { ProjectileKind, ProjectileRecord } from "../generated/interface";
import { records, type View } from "../game/view";
import { instance } from "./batch";
import type { Debris } from "./debris";
import type { Particles } from "./effects";
import { FIGURE_SIZE } from "./figures";
import { dustRing, footDust, splash, trail } from "./emitters";
import { clamp, hash, METRES_PER_UNIT, mix, TILE } from "./scale";
import { Batches, type Stage } from "./stage";

interface Flight {
  id: number; kind: number;
  from: readonly [number, number, number]; to: readonly [number, number, number];
  /** Share of the flight done: on screen, at the last view, and how much one view adds. */
  at: number; goal: number; pace: number;
  seen: number; smoke: number;
}

const MODELS: Record<number, string> = {
  [ProjectileKind.arrow]: "arrow", [ProjectileKind.bolt]: "bolt", [ProjectileKind.fireArrow]: "arrow", [ProjectileKind.javelin]: "javelin", [ProjectileKind.boulder]: "boulder",
};
/** Thickness and length of the model. A crossbow and a ballista shoot the same bolt, so it is between the two. */
const SIZES: Record<number, readonly [number, number]> = {
  [ProjectileKind.arrow]: [0.6, 1.05], [ProjectileKind.fireArrow]: [0.6, 1.05], [ProjectileKind.bolt]: [0.3, 0.5], [ProjectileKind.javelin]: [0.9, 1.25], [ProjectileKind.boulder]: [1, 1],
};
/** Top of the arc as a share of the distance. */
const LOFT: Record<number, number> = { [ProjectileKind.bolt]: 0.05, [ProjectileKind.boulder]: 0.3, [ProjectileKind.oil]: 0 };

export class Projectiles {
  private readonly flights = new Map<number, Flight>();
  private readonly batches: Batches;
  private stamp = 0;
  private interval = 0.1;
  private busy = false;

  constructor(private readonly stage: Stage, private readonly particles: Particles, private readonly debris: Debris) {
    this.batches = new Batches(stage, stage.stillSurface);
  }

  apply(view: View, arrival: number): void {
    this.stamp++;
    this.interval = mix(this.interval, clamp(arrival, 0.02, 0.5), 0.25);
    const words = view.words;
    const point = (x: number, y: number, z: number) => [x * METRES_PER_UNIT, z * METRES_PER_UNIT, y * METRES_PER_UNIT] as const;
    for (const at of records(view.projectiles)) {
      const id = ProjectileRecord.id(words, at);
      const progress = ProjectileRecord.progress(words, at) / 65535;
      let flight = this.flights.get(id);
      if (!flight) {
        flight = {
          id, kind: ProjectileRecord.kind(words, at), at: progress, goal: progress, pace: 0, seen: 0, smoke: 0,
          from: point(ProjectileRecord.fromX(words, at), ProjectileRecord.fromY(words, at), ProjectileRecord.fromZ(words, at)),
          to: point(ProjectileRecord.toX(words, at), ProjectileRecord.toY(words, at), ProjectileRecord.toZ(words, at)),
        };
        this.flights.set(id, flight);
      }
      flight.pace = progress - flight.goal || flight.pace;
      flight.goal = progress;
      flight.seen = this.stamp;
    }
  }

  update(seconds: number): void {
    if (this.flights.size === 0 && !this.busy) return;
    this.busy = this.flights.size > 0;
    const { flames, firelight } = this.stage;
    this.batches.begin();
    for (const flight of this.flights.values()) {
      const gone = flight.seen !== this.stamp;
      // After the last view it finishes its arc at the same speed, unless it vanished early into the fog.
      if (gone && flight.goal + flight.pace * 2.5 < 1) { this.flights.delete(flight.id); continue; }
      const step = (Math.max(flight.pace, 0.01) * seconds) / this.interval;
      flight.at = gone ? flight.at + step : Math.min(flight.at + step * 1.1, flight.goal + flight.pace * 0.5, 1);
      if (flight.at >= 1 && gone) { this.land(flight); this.flights.delete(flight.id); continue; }
      const [x, y, z] = place(flight, Math.min(flight.at, 1));
      if (!this.stage.rig.sees(x, z, 25)) continue;
      const [bx, by, bz] = place(flight, Math.max(0, flight.at - 0.02));
      const flat = Math.hypot(x - bx, z - bz);
      const round = flight.kind === ProjectileKind.boulder;
      const model = MODELS[flight.kind];
      if (model) {
        const [thick, long] = SIZES[flight.kind]!;
        this.batches.get(model).push(instance({
          x, y, z, yaw: Math.atan2(x - bx, z - bz), pitch: round ? flight.at * 16 : -Math.atan2(y - by, Math.max(flat, 0.001)), roll: round ? flight.at * 5 : 0,
          seed: hash(flight.id), glow: flight.kind === ProjectileKind.fireArrow ? 1 : 0, sx: thick, sy: thick, sz: long,
        }));
      }
      if (flight.kind === ProjectileKind.fireArrow) {
        // The arrow outruns its flame, which hangs on behind it.
        const pull = 2.2 / Math.max(Math.hypot(flat, y - by), 0.001);
        firelight.at(x, z, NIGHT.light_flame * TILE, flight.id);
        flames.push(x, y, z, [(bx - x) * pull, (by - y) * pull, (bz - z) * pull], FIGURE_SIZE, hash(flight.id));
      }
      flight.smoke += seconds * (round ? 26 : 34) * this.stage.settings.particles;
      if (flight.smoke > 1) {
        flight.smoke = 0;
        if (round || flight.kind === ProjectileKind.oil) trail(this.particles, x, y, z, false);
        else if (flight.kind === ProjectileKind.fireArrow) trail(this.particles, x, y, z, true);
      }
    }
    this.batches.end();
  }

  /** Flights in the air, for the thin streaks drawn behind them. */
  *streaks(): Generator<readonly [from: readonly [number, number, number], to: readonly [number, number, number], burning: boolean]> {
    for (const flight of this.flights.values()) {
      if (flight.kind === ProjectileKind.boulder || flight.kind === ProjectileKind.oil) continue;
      yield [place(flight, Math.max(0, flight.at - 0.1)), place(flight, Math.min(1, flight.at)), flight.kind === ProjectileKind.fireArrow];
    }
  }

  dispose(): void {
    this.batches.dispose();
  }

  private land({ to, kind }: Flight): void {
    const [x, , z] = to;
    if (!this.stage.rig.sees(x, z, 8)) return;
    const { ground, settings } = this.stage;
    const water = ground.waterAt(x, z);
    const wet = water > ground.heightAt(x, z) && to[1] < water + 0.5;
    const heavy = kind === ProjectileKind.boulder;
    if (wet) splash(this.particles, x, water, z, heavy ? 2 : 0);
    else if (heavy) {
      dustRing(this.particles, x, to[1], z, 1.5, settings.particles);
      for (let i = 0; i < 14 * settings.particles; i++) this.debris.throw(x, to[1] + 0.3, z, 5, 0.35, false);
    } else footDust(this.particles, x, to[1], z, 0.3);
  }
}

function place({ from, to, kind }: Flight, t: number): readonly [number, number, number] {
  const distance = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const loft = (LOFT[kind] ?? 0.14) * distance * 4 * t * (1 - t);
  return [mix(from[0], to[0], t), mix(from[1], to[1], t) + loft, mix(from[2], to[2], t)];
}
