import { Anim, EventKind, EventRecord, UnitFlag, UnitRecord } from "../generated/interface";
import { records, type View } from "../game/view";
import { clamp, METRES_PER_UNIT, mix, yawOfFacing } from "./scale";

/** Further than any unit walks between two views, so it was moved and must not slide across the map. */
const TELEPORT = 8;
export const FADE_IN = 0.25;
const FADE_OUT = 0.35;
/** The fallen lie where they fell for a while, and fade at the end of it. */
const LIE = 9;
const SINK = 1.2;

/** One unit as it is drawn: between the last two positions the simulation reported. */
export interface Track {
  id: number; kind: number; owner: number; flags: number; anim: number; carrying: number; hp: number; morale: number; level: number;
  x: number; y: number; z: number; yaw: number;
  fromX: number; fromY: number; fromZ: number; fromYaw: number;
  toX: number; toY: number; toZ: number; toYaw: number;
  /** Seconds in the current animation. */
  animTime: number;
  /** Distance walked in metres, which drives legs and wheels so that feet never slide. */
  travelled: number;
  /** 0 standing, 1 at full stride, eased. */
  gait: number;
  speed: number;
  age: number;
  /** Seconds since the unit left the views, or -1 while it is in them. */
  gone: number;
  /** Seconds since it last lost health. */
  hurt: number;
  seen: number;
}

/** Smooths 10 to 20 views per second into any frame rate, for any game speed. */
export class Tracks {
  readonly all = new Map<number, Track>();
  private interval = 0.1;
  private since = 0;
  private stamp = 0;
  private started = false;

  /** `arrival` is the time in seconds since the previous view arrived. */
  update(view: View, arrival: number): void {
    this.stamp++;
    // The measured pace, not the tick rate: it also covers pauses, double speed and a slow network.
    if (this.started) this.interval = mix(this.interval, Math.min(0.5, Math.max(0.02, arrival)), 0.25);
    this.since = 0;
    const words = view.words;
    for (const at of records(view.units)) {
      const id = UnitRecord.id(words, at);
      const x = UnitRecord.x(words, at) * METRES_PER_UNIT;
      const y = UnitRecord.z(words, at) * METRES_PER_UNIT;
      const z = UnitRecord.y(words, at) * METRES_PER_UNIT;
      const yaw = yawOfFacing(UnitRecord.facing(words, at));
      const anim = UnitRecord.anim(words, at);
      const hp = UnitRecord.hp(words, at);
      let track = this.all.get(id);
      if (!track) {
        track = {
          id, kind: 0, owner: 0, flags: 0, anim, carrying: 0, hp, morale: 0, level: 0,
          x, y, z, yaw, fromX: x, fromY: y, fromZ: z, fromYaw: yaw, toX: x, toY: y, toZ: z, toYaw: yaw,
          animTime: 0, travelled: 0, gait: 0, speed: 0, age: this.started ? 0 : FADE_IN, gone: -1, hurt: 99, seen: 0,
        };
        this.all.set(id, track);
      }
      if (track.gone >= 0) { track.gone = -1; track.age = 0; track.x = x; track.y = y; track.z = z; }
      if (track.anim !== anim) track.animTime = 0;
      if (hp < track.hp) track.hurt = 0;
      track.kind = UnitRecord.kind(words, at);
      track.owner = UnitRecord.owner(words, at);
      track.flags = UnitRecord.flags(words, at);
      track.anim = anim;
      track.carrying = UnitRecord.carrying(words, at);
      track.hp = hp;
      track.morale = UnitRecord.morale(words, at);
      track.level = UnitRecord.level(words, at);
      track.toX = x; track.toY = y; track.toZ = z;
      // Start from what is on screen, so a late or early view bends the path and never breaks it.
      const jumped = Math.hypot(x - track.x, z - track.z) > TELEPORT;
      track.fromX = jumped ? x : track.x; track.fromY = jumped ? y : track.y; track.fromZ = jumped ? z : track.z;
      track.fromYaw = track.yaw;
      track.toYaw = track.yaw + shortTurn(yaw - track.yaw);
      track.seen = this.stamp;
    }
    // The simulation forgets the dead at once. Only the news says who fell and who walked out of sight.
    const fallen = new Set<number>();
    for (const at of records(view.events)) if (EventRecord.kind(words, at) === EventKind.unitDied) fallen.add(EventRecord.b(words, at));
    for (const track of this.all.values()) {
      if (track.seen === this.stamp || track.gone >= 0) continue;
      track.gone = 0;
      if (fallen.has(track.id)) { track.anim = Anim.die; track.animTime = 0; }
    }
    this.started = true;
  }

  /** Moves every track to the present. `groundAt` gives the height for units that stand on the ground. */
  advance(seconds: number, groundAt: (x: number, z: number) => number): void {
    this.since += seconds;
    const blend = Math.min(1, this.since / this.interval);
    for (const track of this.all.values()) {
      track.age += seconds;
      track.animTime += seconds;
      track.hurt += seconds;
      if (track.gone >= 0) {
        track.gone += seconds;
        if (track.gone > (track.anim === Anim.die ? LIE : FADE_OUT)) this.all.delete(track.id);
        continue;
      }
      const x = mix(track.fromX, track.toX, blend);
      const z = mix(track.fromZ, track.toZ, blend);
      const moved = Math.hypot(x - track.x, z - track.z);
      track.travelled += moved;
      track.speed = Math.hypot(track.toX - track.fromX, track.toZ - track.fromZ) / this.interval;
      track.gait = mix(track.gait, Math.min(1, track.speed / 1.5), Math.min(1, seconds * 10));
      track.x = x;
      track.z = z;
      track.y = track.flags & UnitFlag.onWall ? mix(track.fromY, track.toY, blend) : groundAt(x, z);
      track.yaw = mix(track.fromYaw, track.toYaw, blend);
    }
  }
}

/** 1 when fully there, falling to 0 as a unit disappears. */
export function presence(track: Track): number {
  if (track.gone < 0) return Math.min(1, track.age / FADE_IN);
  return clamp(track.anim === Anim.die ? (LIE - track.gone) / SINK : 1 - track.gone / FADE_OUT, 0, 1);
}

export function shortTurn(angle: number): number {
  return angle - Math.round(angle / (Math.PI * 2)) * Math.PI * 2;
}
