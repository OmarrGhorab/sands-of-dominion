import { Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3, type OrthographicCamera } from "three/webgpu";
import { Rig } from "../renderer/rig";

/** Where the camera stands, where it looks (both in metres; heights above the ground) and how wide, in degrees from top to bottom. */
export interface Pose { eye: readonly [number, number, number]; look: readonly [number, number, number]; fov: number }

/** A film camera in the place of the game's: it has a lens, stands anywhere, and goes where it is told. */
export class LensRig extends Rig {
  readonly lens = new PerspectiveCamera(40, 16 / 9, 0.3, 2400);
  pose: Pose = { eye: [0, 10, 0], look: [10, 0, 10], fov: 40 };
  /** Metres around the focus that the one shadow map covers. */
  shadowReach = 60;
  /** How restless the hand is that holds the camera: 1 is somebody who runs beside the soldiers. */
  shake = 0;
  /** Seconds on the clock of whoever holds the camera. */
  time = 0;
  heightAt: (x: number, z: number) => number = () => 0;
  private pixels = 1;
  private readonly frustum = new Frustum();
  private readonly ball = new Sphere();
  private readonly focus = new Vector3();

  constructor(canvas: HTMLCanvasElement) {
    super(canvas);
    // Everything that draws asks for `camera` and only needs its matrices.
    (this as { camera: unknown }).camera = this.lens as unknown as OrthographicCamera;
  }

  override get center(): { readonly x: number; readonly y: number; readonly z: number } { return this.focus; }
  override get currentZoom(): number { return 4; }
  /** At the place the lens looks at, so that people are as detailed as they are large. */
  override get metresPerPixel(): number {
    const { eye, look, fov } = this.pose;
    return (2 * Math.hypot(eye[0] - look[0], eye[1] - look[1], eye[2] - look[2]) * Math.tan((fov * Math.PI) / 360)) / this.pixels;
  }
  override get reach(): number { return this.shadowReach; }

  override resize(width: number, height: number): void {
    // The game's camera asks for its first size before this one has a lens.
    if (!this.lens) return;
    this.pixels = height;
    this.lens.aspect = width / height;
    this.lens.updateProjectionMatrix();
  }

  override advance(): void {
    const { eye, look, fov } = this.pose;
    const { lens, focus } = this;
    lens.fov = fov;
    lens.position.set(eye[0], eye[1] + this.heightAt(eye[0], eye[2]), eye[2]);
    const aim = new Vector3(look[0], look[1] + this.heightAt(look[0], look[2]), look[2]);
    lens.lookAt(aim);
    if (this.shake) {
      const t = this.time;
      const sway = (a: number, b: number, c: number): number => (Math.sin(t * a) + Math.sin(t * b + 1) * 0.6 + Math.sin(t * c + 2) * 0.3) * this.shake * 0.004 * (fov / 40);
      lens.rotateX(sway(5.1, 11.3, 23));
      lens.rotateY(sway(4.3, 9.7, 19));
      lens.rotateZ(sway(3.1, 7.9, 13) * 0.6);
    }
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld(true);
    this.frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse), lens.coordinateSystem);
    // Shadows are sharpest in front of the lens, where the eye rests.
    const ahead = aim.sub(lens.position).setY(0);
    focus.copy(lens.position).add(ahead.setLength(Math.min(ahead.length(), this.shadowReach * 0.75)));
    focus.y = 0;
    this.moved = true;
  }

  /** Wider than the picture, for the long shadows of what stands beside it. */
  override sees(x: number, z: number, radius: number): boolean {
    this.ball.center.set(x, this.heightAt(x, z) + 3, z);
    this.ball.radius = radius + 14;
    return this.frustum.intersectsSphere(this.ball);
  }
}
