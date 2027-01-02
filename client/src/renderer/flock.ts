import { hash, mix } from "./scale";
import { between, go, Soul, stay, type Life, type Spot } from "./soul";

/** Seconds in the air after a fright, and to rise or come down. */
const ALOFT = 9;
const RISE = 2.2;

/** Birds that feed together, rise together when somebody walks among them, and come down again at the same place. */
export class Flock {
  readonly birds: Soul[];
  over = false;
  private readonly spots: Spot[];
  private age = 0;
  private aloft: boolean;
  /** Seconds since they took off, or until they fly for no reason. */
  private clock: number;

  /** They leave for good after `stays` seconds. Those that will arrive from the sky, the others have always been there. */
  constructor(readonly key: string, readonly at: Spot, count: number, size: number, private readonly stays = Infinity) {
    this.spots = Array.from({ length: count }, (_, i) => {
      const [a, r] = [i * 2.4, 0.5 + Math.sqrt(i) * 0.85];
      return [at[0] + Math.sin(a) * r, at[1] + Math.cos(a) * r];
    });
    this.aloft = Number.isFinite(stays);
    this.birds = this.spots.map((spot, i) => {
      const bird = new Soul(key, hash(Math.round(spot[0] * 7 + spot[1] * 13), i), size, ...spot, () => feed(spot));
      bird.fade = this.aloft ? 0 : 1;
      return bird;
    });
    this.clock = this.aloft ? RISE : between(15, 50);
  }

  update(seconds: number, disturbed: boolean): void {
    this.age += seconds;
    const leaving = this.age > this.stays;
    if (!this.aloft) {
      this.clock -= seconds;
      if (!disturbed && !leaving && this.clock > 0) return;
      this.aloft = true;
      this.clock = 0;
    }
    // Nobody lands at the feet of soldiers, nor when it is time to go.
    this.clock = disturbed || leaving ? Math.min(this.clock + seconds, ALOFT) : this.clock + seconds;
    if (this.clock > ALOFT + RISE) { this.aloft = false; this.clock = between(20, 60); }
    const high = this.aloft ? ease(Math.min(1, this.clock / RISE, (ALOFT + RISE - this.clock) / RISE)) : 0;
    this.birds.forEach((bird, i) => {
      bird.aloft = this.aloft;
      const turn = this.age * 0.75 + i * 0.55 + bird.seed;
      const reach = 6 + (i % 3) * 1.6;
      const [sx, sz] = this.spots[i]!;
      const [x, z] = [mix(sx, this.at[0] + Math.sin(turn) * reach, high), mix(sz, this.at[1] + Math.cos(turn) * reach, high)];
      if (Math.hypot(x - bird.x, z - bird.z) > 0.001) bird.yaw = Math.atan2(x - bird.x, z - bird.z);
      bird.x = x; bird.z = z;
      bird.lift = high * (6.5 + (i % 4) * 0.8 + Math.sin(turn * 1.7) * 0.6);
      bird.act = !this.aloft ? undefined : high < 0.95 || Math.sin(this.age * 1.3 + i) > 0.1 ? "fly" : "glide";
      bird.fade = Math.min(1, Math.max(0, bird.fade + (leaving ? -0.4 : 0.6) * seconds));
    });
    this.over = leaving && this.birds.every((bird) => bird.fade <= 0);
  }
}

const ease = (t: number): number => t * t * (3 - 2 * t);

function* feed(spot: Spot): Life {
  for (;;) {
    yield stay(3.6, "work");
    yield stay(between(0.5, 3));
    yield go([spot[0] + between(-0.5, 0.5), spot[1] + between(-0.5, 0.5)], 0.45);
  }
}
