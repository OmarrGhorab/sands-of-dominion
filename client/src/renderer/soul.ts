import { Anim } from "../generated/interface";
import type { Mover } from "./acting";
import type { ClipName } from "./figure";
import { mix } from "./scale";
import { shortTurn } from "./tracks";

/** A place on the map in metres, as (x, z). */
export type Spot = readonly [number, number];

/** What somebody does next: stay for some seconds, or go somewhere. `act` is a clip that replaces standing or walking. */
export type Beat =
  | { seconds: number; act?: ClipName | undefined; face?: Spot | undefined; hidden?: boolean }
  | { to: Spot; pace: number; act?: ClipName | undefined };

/** One beat after another. After a walk it hears whether there was a way. */
export type Life = Generator<Beat, void, boolean>;

/** Finds a way around houses and water, or nothing when there is none near enough. */
export type Guide = (from: Spot, to: Spot) => Spot[] | undefined;

export const stay = (seconds: number, act?: ClipName, face?: Spot): Beat => ({ seconds, act, face });
export const go = (to: Spot, pace: number, act?: ClipName): Beat => ({ to, pace, act });
export const between = (low: number, high: number): number => low + Math.random() * (high - low);

/** Seconds between two looks for danger. */
const WATCH = 0.5;

/** A person or an animal that only lives on screen. The game knows nothing of it. */
export class Soul implements Mover {
  readonly anim = Anim.idle;
  readonly animTime = 0;
  travelled = 0;
  gait = 0;
  speed = 0;
  act?: ClipName | undefined;
  /** Metres above the ground, and whether somebody else moves it: a flock in the air. */
  lift = 0;
  aloft = false;
  /** 1 when outdoors, 0 once the door is shut behind them. */
  fade = 0;
  private way: Spot[] = [];
  private pace = 0;
  private rest = 0;
  private face?: Spot | undefined;
  private hidden = false;
  private reached = true;
  private life: Life;
  /** Seconds until the next look over the shoulder. */
  private look: number;
  private alarmed = false;
  yaw: number;

  /** `alarm` is asked twice a second, also in the middle of a walk: what it returns comes first, and then life begins anew. */
  constructor(readonly key: string, readonly seed: number, readonly size: number, public x: number, public z: number, private readonly begin: (self: Soul) => Life, private readonly alarm?: (self: Soul) => Life | undefined) {
    this.yaw = seed * Math.PI * 2;
    this.look = seed * WATCH;
    this.life = begin(this);
  }

  update(seconds: number, guide?: Guide): void {
    if (this.aloft) { this.way = []; this.rest = 0; return; }
    if (this.alarm && (this.look -= seconds) < 0) {
      this.look = WATCH;
      const flight = this.alarm(this);
      if (flight && !this.alarmed) { this.life = flight; this.way = []; this.rest = 0; }
      this.alarmed = flight !== undefined;
    }
    this.rest -= seconds;
    if (!this.way.length && this.rest <= 0) this.next(guide);
    const [goal] = this.way;
    const walking = goal !== undefined;
    if (goal) this.walk(goal, seconds);
    else if (this.face) this.turn(Math.atan2(this.face[0] - this.x, this.face[1] - this.z), seconds * 5);
    this.speed = walking ? this.pace : 0;
    this.gait = mix(this.gait, walking ? 1 : 0, Math.min(1, seconds * 8));
    this.fade = Math.min(1, Math.max(0, this.fade + (this.hidden ? -seconds : seconds) * 2.5));
  }

  private next(guide?: Guide): void {
    const step = this.life.next(this.reached);
    this.reached = true;
    if (step.done) { this.life = this.begin(this); this.rest = 0.1; this.act = undefined; return; }
    const beat = step.value;
    this.act = beat.act;
    if ("to" in beat) {
      this.hidden = false;
      const from: Spot = [this.x, this.z];
      const way = guide ? guide(from, beat.to) : [beat.to];
      this.reached = way !== undefined;
      this.way = way ?? [];
      this.pace = beat.pace;
      this.face = undefined;
      // Somebody with nowhere to go thinks about it for a moment, or a life of failed walks would never end.
      if (!way) { this.rest = 0.5; this.act = undefined; }
    } else {
      this.rest = beat.seconds;
      this.face = beat.face;
      this.hidden = beat.hidden ?? false;
    }
  }

  private walk(goal: Spot, seconds: number): void {
    let left = seconds * this.pace;
    let [tx, tz] = goal;
    while (left > 0) {
      const [dx, dz] = [tx - this.x, tz - this.z];
      const far = Math.hypot(dx, dz);
      const step = Math.min(left, far);
      if (far > 1e-3) { this.x += (dx / far) * step; this.z += (dz / far) * step; this.travelled += step; this.turn(Math.atan2(dx, dz), seconds * 7); }
      left -= step;
      if (step < far) return;
      this.way.shift();
      if (!this.way.length) return;
      [tx, tz] = this.way[0]!;
    }
  }

  private turn(to: number, share: number): void {
    this.yaw += shortTurn(to - this.yaw) * Math.min(1, share);
  }
}
