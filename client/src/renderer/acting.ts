import { Anim } from "../generated/interface";
import type { Clip, ClipName, Clips } from "./figure";
import type { Track } from "./tracks";

/** Seconds to pass from one clip to the next. */
const BLEND = 0.18;
/** A drawn weapon is lowered when no blow has followed for this long. */
const GUARD = 1.4;
/** Rounds a second from which a walk looks hurried and a run begins, and the one below which it ends. */
const HURRIED = 1.6;
const CALM = 1.45;

/** Two rows of bone matrices and how far it is from one to the other. */
export interface Moment { from: number; to: number; share: number }

/** What a figure has to know about whoever it draws. */
export type Mover = Pick<Track, "anim" | "animTime" | "travelled" | "gait" | "speed"> & {
  /** What people and animals do that the simulation has no name for. It replaces everything else. */
  act?: ClipName | undefined;
};

/** Share of a round per second by which a step may be longer or shorter to fall in with the others. */
const FALL_IN = 0.16;

/** The beat to which soldiers of one kind march: where in the round their feet are on average. */
export class Beat {
  private x = 0;
  private y = 0;
  /** Where everybody was in the last frame, unless nobody walked. */
  phase: number | undefined;

  /** Once per frame, before anybody steps. */
  begin(): void {
    this.phase = this.x || this.y ? Math.atan2(this.y, this.x) / (Math.PI * 2) : undefined;
    this.x = this.y = 0;
  }

  /** How much somebody at `phase` (0 to 1) should hurry, in rounds. */
  pull(phase: number, seconds: number): number {
    this.x += Math.cos(phase * Math.PI * 2);
    this.y += Math.sin(phase * Math.PI * 2);
    return this.phase === undefined ? 0 : Math.sin((this.phase - phase) * Math.PI * 2) * FALL_IN * Math.min(seconds, 0.1);
  }
}

/** What one unit is doing with its body. */
export class Actor {
  private name: ClipName = "idle";
  private since = 0;
  private blend = 1;
  /** The row shown when the last clip was left. */
  private left = 0;
  private shown = 0;
  /** Where a walk began, so that everybody starts on the same foot. */
  private start = 0;
  /** Rounds added to those the distance makes, to be in step with the others. */
  private gained = 0;
  readonly moment: Moment = { from: 0, to: 0, share: 0 };

  /**
   * `size` is how much larger than life the figure is drawn, `seed` keeps a crowd from breathing together and `beat`
   * is what soldiers march to.
   */
  play(clips: Clips, track: Mover, seconds: number, size: number, seed: number, beat?: Beat): Moment {
    const wanted = this.choose(clips, track, size);
    this.since += seconds;
    if (wanted !== this.name || (isBlow(wanted) && track.animTime < this.since - seconds - 0.05 && track.anim === BLOWS[wanted])) {
      const pacing = clips[this.name]?.stride && clips[wanted]?.stride;
      if (!pacing && clips[wanted]?.stride) { this.start = track.travelled; this.gained = beat?.phase ?? 0; }
      this.left = this.shown;
      this.name = wanted;
      this.since = 0;
      this.blend = 0;
    }
    this.blend = Math.min(1, this.blend + seconds / BLEND);
    const clip = clips[wanted] ?? clips.idle;
    const rounds = clip.stride ? (track.travelled - this.start) / (clip.stride * size) + this.gained : 0;
    if (wanted === "walk" && beat) this.gained += beat.pull(rounds % 1, seconds);
    const at = clip.stride ? rounds * clip.count : (this.since + (clip.once || (wanted !== "idle" && wanted !== "work") ? 0 : seed * 9)) * clip.rate;
    const { moment } = this;
    const last = clip.count - 1;
    if (clip.once || (clip.hold && isBlow(wanted))) {
      moment.from = clip.first + Math.min(last, Math.floor(at));
      moment.to = clip.first + Math.min(last, Math.floor(at) + 1);
      moment.share = at >= last ? 0 : at % 1;
    } else {
      const round = ((at % clip.count) + clip.count) % clip.count;
      const row = Math.min(last, Math.floor(round));
      moment.from = clip.first + row;
      moment.to = clip.first + ((row + 1) % clip.count);
      moment.share = round - row;
    }
    this.shown = moment.share < 0.5 ? moment.from : moment.to;
    if (this.blend < 1) {
      moment.to = this.shown;
      moment.from = this.left;
      moment.share = this.blend * this.blend * (3 - 2 * this.blend);
    }
    return moment;
  }

  private choose(clips: Clips, track: Mover, size: number): ClipName {
    const { anim, act } = track;
    if (act && clips[act]) return act;
    if (anim === Anim.die) return clips.die ? "die" : "idle";
    if (anim === Anim.rest && clips.sit) return "sit";
    for (const name of ["attack", "shoot", "work", "repair"] as const) if (anim === BLOWS[name]) return clips[name] ? name : "idle";
    if (track.gait > 0.2 || track.speed > 0.3) {
      if (anim === Anim.carry && clips.carry) return "carry";
      return pace(clips, track.speed, size, this.name);
    }
    // The simulation is done with a blow before the arm has come back.
    const clip = clips[this.name];
    if (isBlow(this.name) && clip && this.since < clip.count / clip.rate + GUARD) return this.name;
    return "idle";
  }
}

const BLOWS = { attack: Anim.attack, shoot: Anim.shoot, work: Anim.work, repair: Anim.repair } as const;
const isBlow = (name: ClipName): name is "attack" | "shoot" => name === "attack" || name === "shoot";

/** The slowest way to go that does not look hurried. Keeps the current one near the border between two. */
export function pace(clips: Clips, speed: number, size: number, now: ClipName): ClipName {
  const ways = (["walk", "run", "charge"] as const).filter((name) => clips[name]);
  for (const name of ways) {
    const beat = speed / (clips[name]!.stride! * size);
    const natural = clips[name]!.rate / clips[name]!.count;
    const most = natural * (ways.indexOf(now as "walk") > ways.indexOf(name) ? CALM : HURRIED);
    if (beat <= most) return name;
  }
  return ways.at(-1) ?? "walk";
}

export type { Clip };
