import type { Cast, House, Person, Side, Spot, Subject } from "./cast.ts";
import type { MomentKind } from "./moments.ts";
import type { Pose } from "./rig.ts";

/** Seconds of a clip, and the second at which the moment comes. */
export const LENGTH = 30;
export const DROP = 16;

export type Role = "wide" | "mine" | "theirs" | "clash" | "peak" | "after" | "end";

/** One cut: when it is on screen, and which part of the match it shows. Seconds of the match count from the moment. */
export interface Cut {
  role: Role;
  from: number; to: number;
  /** Seconds of the clip against seconds of the match. Time never runs backwards, not even from one cut to the next. */
  clock: readonly (readonly [film: number, world: number])[];
}

/** Seconds of the match that pass unseen before the first picture, so that fires smoke and everybody walks. */
const WARM = 2.5;

/** When the music's beats fall in the clip. */
export interface Pulse { first: number; beat: number }

/** Cuts before the moment, each with how fast time passes, and those after it. */
const BEFORE: readonly (readonly [Role, from: number, speed: number])[] = [["wide", 0, 1.5], ["mine", 4, 1], ["theirs", 7.6, 1], ["clash", 10.8, 0.85]];
const AFTER: readonly (readonly [Role, from: number, speed: number])[] = [["after", 20, 1.2], ["end", 25, 1]];
const PEAK = 14;
/** The world slows down just before the moment, and is back up to speed when the dust flies. */
const SLOW = 0.32;
const LEAD = 0.9;
const LINGER = 2.4;
/** Seconds of the match that nobody sees between two cuts. */
const SKIP = 0.25;

/** The cuts of a clip, on the beat. `before` is how many seconds of the match there are before the moment. */
export function cuts(kind: MomentKind, pulse: Pulse, before = Infinity): Cut[] {
  const made = script(kind, pulse);
  // A moment right after the beginning of a match has little before it, which then passes more slowly.
  const pivot = kind === "town" ? 0 : made.find(({ role }) => role === "peak")!.clock[0]![1];
  const start = made[0]!.clock[0]![1];
  const share = Math.min(1, (before - WARM + pivot) / (pivot - start));
  if (share < 1) for (const cut of made) if (cut.role !== "peak" && cut.clock[0]![1] < pivot) cut.clock = cut.clock.map(([film, world]) => [film, pivot + (world - pivot) * Math.max(0.02, share)]);
  return made;
}

function script(kind: MomentKind, pulse: Pulse): Cut[] {
  const snap = (second: number): number => Math.max(0, pulse.first + Math.round((second - pulse.first) / pulse.beat) * pulse.beat);
  if (kind === "town") {
    const roles: Role[] = ["wide", "mine", "clash", "theirs", "after", "end"];
    const at = roles.map((_, i) => (i ? snap(i * 5) : 0));
    return roles.map((role, i) => ({ role, from: at[i]!, to: at[i + 1] ?? LENGTH, clock: [[at[i]!, at[i]! - LENGTH], [at[i + 1] ?? LENGTH, (at[i + 1] ?? LENGTH) - LENGTH]] }));
  }
  const drop = snap(DROP);
  const [start, stop] = [snap(PEAK), snap(AFTER[0]![1])];
  const slow = [drop - LEAD, Math.min(stop - 0.5, drop + LINGER)] as const;
  const clock = [[start, -LEAD * SLOW - (slow[0] - start)], [slow[0], -LEAD * SLOW], [slow[1], (slow[1] - drop) * SLOW], [stop, (slow[1] - drop) * SLOW + (stop - slow[1])]] as const;
  const made: Cut[] = [{ role: "peak", from: start, to: stop, clock }];
  for (const [role, second, speed] of [...BEFORE].reverse()) {
    const next = made[0]!;
    const from = second ? snap(second) : 0;
    const end = next.clock[0]![1] - SKIP;
    made.unshift({ role, from, to: next.from, clock: [[from, end - (next.from - from) * speed], [next.from, end]] });
  }
  AFTER.forEach(([role, second, speed], i) => {
    const from = snap(second);
    const to = AFTER[i + 1] ? snap(AFTER[i + 1]![1]) : LENGTH;
    const begin = made.at(-1)!.clock.at(-1)![1] + SKIP;
    made.push({ role, from, to, clock: [[from, begin], [to, begin + (to - from) * speed]] });
  });
  return made;
}

/** The part of the match that a clip needs, in seconds from the moment. */
export const spanOf = (cuts: readonly Cut[]): readonly [from: number, to: number] => [cuts[0]!.clock[0]![1] - WARM, cuts.at(-1)!.clock.at(-1)![1]];

/** Seconds of the match at a second of the clip. */
export function worldAt({ clock }: Cut, second: number): number {
  const i = Math.max(1, clock.findIndex(([film], at) => at > 0 && second <= film));
  const [[a, from], [b, to]] = [clock[i - 1]!, clock[i]!];
  return from + ((second - a) / (b - a)) * (to - from);
}

/** And the other way around. */
export const secondAt = ({ clock, ...cut }: Cut, world: number): number => worldAt({ ...cut, clock: clock.map(([film, at]) => [at, film] as const) }, world);

/** What a camera has to look over, in metres. */
export interface Land {
  ground(x: number, z: number): number;
  /** The height of whatever stands there. */
  top(x: number, z: number): number;
}

export interface Shot extends Cut {
  /** The camera at a share of the cut, from 0 to 1. Heights are absolute. */
  pose(share: number): Pose;
  /** How restless the hand is. */
  shake: number;
  /** Metres that shadows have to reach. */
  shadows: number;
}

/** How a camera moves through a cut: around what it looks at, closer or farther, up or down. Each pair is its beginning and end. */
interface Move {
  /** Metres from the eye to what it looks at. */
  distance: readonly [number, number];
  /** Degrees above the horizon. */
  rise: readonly [number, number];
  /** Degrees around, over the whole cut. */
  turn: number;
  fov: readonly [number, number];
  /** Metres above the ground that the lens looks at. */
  aim: number;
  shake?: number;
  /** Where the eye would like to stand, in degrees from the way the player's soldiers face. */
  stand: readonly number[];
}

const DEGREE = Math.PI / 180;
const STEP = 10;
/** Degrees that a camera may stand higher than wished to see over a wall, and what that costs. */
const LIFTS = [[0, 0], [7, 0.8], [15, 2], [26, 4], [40, 7]] as const;
/** Where a cut is checked, as shares of it. */
const CHECKS = [0, 0.17, 0.34, 0.5, 0.67, 0.84, 1];
/** Width of the picture against its height. */
const UPRIGHT = 9 / 16;
const between = ([from, to]: readonly [number, number], share: number): number => from + (to - from) * share;
const apart = (a: number, b: number): number => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

/** Fewer people than this in a picture that is about people, and another one is taken. */
const LONELY = 1.5;

/** Metres that a building site reaches up, with its poles and planks. */
const SCAFFOLD = 10;
/** Moments that are about a building coming down. */
const TOPPLES: ReadonlySet<MomentKind> = new Set(["conquest", "breach", "fall"]);

/** Chooses every camera of the clip. `sun` is the direction the light comes from, in degrees. */
export function direct(cuts: readonly Cut[], kind: MomentKind, cast: Cast, { ground, top }: Land, sun: number): Shot[] {
  const scaffold = (x: number, z: number): boolean => cast.growing.some(({ at, half }) => Math.max(Math.abs(at[0] - x), Math.abs(at[1] - z)) < half + 1);
  const land: Land = { ground, top: (x, z) => Math.max(top(x, z), scaffold(x, z) ? ground(x, z) + SCAFFOLD : 0) };
  const still = (at: Spot, radius: number): Subject => ({ at: () => at, radius });
  const wishes = { facing: axis(cast), sun, edge: cast.edge };
  const sights = kind === "town" ? tour(cast.houses) : [];
  // A shed that burns down in the middle of a fight is not what the fight was about.
  const ruin = TOPPLES.has(kind) ? cast.ruin : undefined;
  let last: number | undefined;
  return cuts.map((cut, i) => {
    const [start, end] = [cut.clock[0]![1], cut.clock.at(-1)![1]];
    const made = (shot: Placed, move: Move): Shot => {
      last = shot.azimuth;
      return { ...cut, pose: shot.pose, shake: move.shake ?? 0, shadows: Math.min(150, Math.max(26, Math.max(...move.distance) * 1.4)) };
    };
    const house = sights[i];
    if (house) {
      const move = stroll(cut.role, house.half);
      return made(place(cut, still(house.at, house.half), move, land, { ...wishes, last, cast: undefined }, () => 1), move);
    }
    const spot = ruin ? still(ruin.at, ruin.half) : still(cast.spot, 8);
    const sides: readonly (Side | "both")[] = cut.role === "mine" ? ["mine", "both"] : cut.role === "theirs" ? ["theirs", "both", "mine"] : cut.role === "clash" ? ["both", "mine"] : cut.role === "peak" && !ruin ? ["both"] : [];
    const move = action(cut.role, spot.radius, ruin !== undefined);
    let best: Placed | undefined;
    for (const side of sides) {
      const subject = cast.group(side, start, end);
      if (!subject) continue;
      const shot = place(cut, subject, move, land, { ...wishes, last, cast }, ({ mine }) => (side === "both" || mine === (side === "mine") ? 1 : 0.5));
      if (!best || shot.seen > best.seen) best = shot;
      if (best.seen >= LONELY) break;
    }
    return made(best ?? place(cut, spot, move, land, { ...wishes, last, cast }, () => 1), move);
  });
}

/** Degrees in which the player's soldiers look at their enemies. */
function axis(cast: Cast): number {
  const from = cast.middle("mine", -6) ?? cast.spot;
  const to = cast.middle("mine", -6) && cast.middle("theirs", -6) ? cast.middle("theirs", -6)! : cast.spot;
  const way = [to[0] - from[0], to[1] - from[1]] as const;
  return Math.hypot(...way) < 1 ? 0 : Math.atan2(way[1], way[0]) / DEGREE;
}

/** The cameras of a fight. */
function action(role: Role, radius: number, ruin: boolean): Move {
  switch (role) {
    // From behind the player's own lines, so that the enemy is what the clip drives towards.
    case "wide": return { distance: [radius + 56, radius + 36], rise: [17, 11], turn: 14, fov: [44, 40], aim: 3, stand: [145, 215, 180] };
    case "mine": return { distance: [21, 17], rise: [9, 7], turn: 12, fov: [36, 34], aim: 2, shake: 0.4, stand: [40, -40, 65, -65] };
    case "theirs": return { distance: [22, 17], rise: [8, 7], turn: -12, fov: [36, 33], aim: 2, shake: 0.5, stand: [140, 220, 115, 245] };
    case "clash": return { distance: [11.5, 9.5], rise: [13, 10], turn: 26, fov: [36, 33], aim: 1.3, shake: 0.9, stand: [90, -90, 120, -120, 60, -60] };
    case "peak": return ruin
      ? { distance: [radius * 2.4 + 24, radius * 2 + 15], rise: [9, 12], turn: 24, fov: [44, 41], aim: 4 + radius * 0.3, shake: 0.6, stand: [150, 210, 180, 110, 250] }
      : { distance: [13, 9.5], rise: [14, 9], turn: 50, fov: [38, 33], aim: 1.3, shake: 0.4, stand: [90, -90, 50, -50, 130, -130] };
    case "after": return { distance: [20, 42], rise: [10, 30], turn: 48, fov: [42, 44], aim: 1.5, stand: [30, -30, 90, -90, 150, 210] };
    case "end": return { distance: [58, 74], rise: [15, 19], turn: 16, fov: [44, 46], aim: 8, stand: [180, 0, 90, -90] };
  }
}

/** The cameras of a quiet match. */
function stroll(role: Role, half: number): Move {
  const wide = half * 2 + 26;
  switch (role) {
    case "wide": return { distance: [wide * 1.5, wide], rise: [20, 12], turn: 30, fov: [44, 40], aim: 6, stand: [0] };
    case "end": return { distance: [wide, wide * 1.8], rise: [14, 24], turn: 34, fov: [42, 46], aim: 8, stand: [0] };
    default: return { distance: [half * 2 + 17, half * 2 + 12], rise: [11, 8], turn: role === "clash" ? -34 : 34, fov: [40, 36], aim: 2.5, stand: [0] };
  }
}

/** Nobody looks at these for their own sake. */
const PLAIN: ReadonlySet<string> = new Set(["wall", "stairs", "trench", "canal"]);

/** The keep first and last, and between them one house of each kind, the biggest first. */
function tour(houses: readonly House[]): House[] {
  const keep = houses.find(({ role }) => role === "keep");
  const seen = new Set<string>();
  const others = [...houses].sort((one, two) => two.half - one.half).filter((one) => one !== keep && !PLAIN.has(one.role) && !seen.has(one.key) && seen.add(one.key));
  const first = keep ?? others[0];
  return first ? [first, ...others.slice(0, 4), ...Array<House>(Math.max(0, 4 - others.length)).fill(first), first] : [];
}

interface Scene { share: number; people: readonly Person[]; blocked: Blocked }
interface Wishes { facing: number; sun: number; last: number | undefined; cast: Cast | undefined; edge: number }
interface Placed { pose: Shot["pose"]; azimuth: number; cost: number; /** How much there is to see, in people. */ seen: number }

/** Tries cameras all around at a few heights, and takes the one that sees best. `heart` says how much the cut is about somebody. */
function place(cut: Cut, subject: Subject, move: Move, land: Land, { facing, sun, last, cast, edge }: Wishes, heart: (one: Person) => number): Placed {
  const timeAt = (share: number): number => worldAt(cut, cut.from + (cut.to - cut.from) * share);
  const pose = (azimuth: number, lift: number, share: number, floor: number): Pose => {
    const [x, z] = subject.at(timeAt(share));
    const around = (azimuth + move.turn * (share - 0.5)) * DEGREE;
    const rise = (between(move.rise, share) + lift) * DEGREE;
    const distance = between(move.distance, share);
    return { eye: [x + Math.cos(around) * Math.cos(rise) * distance, floor + move.aim + Math.sin(rise) * distance, z + Math.sin(around) * Math.cos(rise) * distance], look: [x, floor + move.aim, z], fov: between(move.fov, share) };
  };
  // One height for the whole cut: a camera that follows every bump of the ground looks like a mistake.
  const floor = Math.max(...CHECKS.map((share) => land.ground(...subject.at(timeAt(share)))));
  const scenes = CHECKS.map((share): Scene => { const people = cast?.people(timeAt(share)) ?? []; return { share, people, blocked: walls(people, land, edge) }; });
  let best = { cost: Infinity, azimuth: 0, lift: 0, seen: 0 };
  for (let azimuth = 0; azimuth < 360; azimuth += STEP) {
    const wish = Math.min(...move.stand.map((angle) => apart(facing + angle, azimuth))) / 45;
    // Light from the side shows shapes, light from behind the camera flattens them, and against the light they are black.
    const light = apart(azimuth, sun) < 50 ? 1 : apart(azimuth, sun) > 125 ? 5 : 0;
    // Two cuts from the same side look like one that stumbles.
    const same = last !== undefined && apart(azimuth, last) < 40 ? 5 : 0;
    for (const [lift, price] of LIFTS) {
      let cost = wish + light + same + price;
      let [seen, worst] = [0, 0];
      for (const scene of scenes) {
        if (cost >= best.cost) break;
        const found = faults(pose(azimuth, lift, scene.share, floor), subject.radius, scene, land, edge, heart);
        cost += found.cost / scenes.length;
        seen += found.seen / scenes.length;
        worst = Math.max(worst, found.cost);
      }
      // A roof that passes the lens for a second spoils the cut, however good the rest of it is.
      cost += worst;
      if (cost < best.cost) best = { cost, azimuth, lift, seen };
    }
  }
  return { ...best, pose: (share) => pose(best.azimuth, best.lift, share, floor) };
}

/** A ram or a siege tower hides as much as a shed: metres around its middle, and above the ground. */
const ENGINE = { radius: 2.3, height: 3 };
type Blocked = (x: number, y: number, z: number) => boolean;
/** What a look may not pass through. */
const walls = (people: readonly Person[], land: Land, edge: number): Blocked => {
  const engines = people.filter(({ engine }) => engine);
  return (x, y, z) => x >= 0 && z >= 0 && x < edge && z < edge && (land.top(x, z) > y || engines.some((one) => Math.hypot(one.x - x, one.z - z) < ENGINE.radius && land.ground(x, z) + ENGINE.height > y));
};
/** Whether nothing stands between two points, apart from what is within `near` metres of the second. */
function clear(from: Pose["eye"], to: Pose["eye"], near: number, blocked: Blocked): boolean {
  const way = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  const length = Math.hypot(way[0], way[2]);
  for (let along = 1; along < length - near; along += 1.2) if (blocked(from[0] + (way[0] * along) / length, from[1] + (way[1] * along) / length, from[2] + (way[2] * along) / length)) return false;
  return true;
}

/** Parts of the picture that should be open, as shares of half its width and height. */
const OPEN = [-0.75, -0.25, 0.25, 0.75].flatMap((x) => [-0.35, 0.25].map((y) => [x, y] as const));

/** Nobody is followed by a lens from closer than this, in metres. */
const SHY = 5;

/** What is wrong with a camera: from 0 for one that sees everything to about 20, and more for one inside a wall. */
function faults(pose: Pose, radius: number, { people, blocked }: Scene, land: Land, edge: number, heart: (one: Person) => number): { cost: number; seen: number } {
  const { eye, look, fov } = pose;
  const outside = Math.max(0, 3 - eye[0], 3 - eye[2], eye[0] - edge + 3, eye[2] - edge + 3);
  if (blocked(eye[0], eye[1] - 1.5, eye[2])) return { cost: 40, seen: 0 };
  const ahead = [look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]] as const;
  const length = Math.hypot(...ahead);
  const flat = Math.hypot(ahead[0], ahead[2]);
  const side = [-ahead[2] / flat, ahead[0] / flat] as const;
  const tall = Math.tan((fov * DEGREE) / 2);
  const wide = tall * UPRIGHT;
  let cost = Math.min(4, outside * 0.15) + (clear(eye, look, Math.max(1.5, radius), blocked) ? 0 : 7);
  // A wall right in front of the lens hides half of the picture even if the middle is free.
  const reach = length * 0.6;
  for (const [x, y] of OPEN) {
    const goal = [eye[0] + (ahead[0] / length) * reach + side[0] * x * wide * reach, eye[1] + (ahead[1] / length) * reach + y * tall * reach, eye[2] + (ahead[2] / length) * reach + side[1] * x * wide * reach] as const;
    if (!clear(eye, goal, 0, blocked)) cost += 12 / OPEN.length;
  }
  let seen = 0;
  for (const one of people) {
    const foot = one.up ? land.top(one.x, one.z) : land.ground(one.x, one.z);
    const to = [one.x - eye[0], one.z - eye[2]] as const;
    const depth = (to[0] * ahead[0] + to[1] * ahead[2]) / flat;
    if (Math.hypot(...to) < SHY && Math.abs(eye[1] - foot - 1) < SHY) cost += 2;
    if (depth < 3 || depth > length * 3) continue;
    const beside = Math.abs(to[0] * side[0] + to[1] * side[1]) / depth / wide;
    const height = Math.abs((look[1] - eye[1]) * (depth / flat) + eye[1] - foot - 1) / depth / tall;
    if (beside > 0.85 || height > 0.9 || one.engine) continue;
    if (clear(eye, [one.x, foot + 1.4, one.z], 0.8, blocked)) seen += heart(one) * Math.min(1, length / depth) * (one.fighting ? 1.6 : 1) * (1.2 - beside * 0.5);
  }
  return { cost: people.length ? cost + 7 * (4 / (4 + seen)) : cost, seen };
}
