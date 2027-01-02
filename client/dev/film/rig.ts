import { LensRig, type Pose } from "../../src/highlights/rig";

export type { Pose };

/** Follows a path, and draws everybody in full detail however far away. */
export class FilmRig extends LensRig {
  path: (seconds: number) => Pose = () => this.pose;
  override get metresPerPixel(): number { return 0.01; }
  override advance(seconds = 0): void {
    this.time += seconds;
    this.pose = this.path(Math.max(0, this.time));
    super.advance();
  }
}
