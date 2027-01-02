import { OrthographicCamera, RenderTarget, WebGLCoordinateSystem, type Camera, type Scene, type WebGPURenderer } from "three/webgpu";
import type { AerialPhoto } from "../game/contract";

/** Pixels along one side: as many as the minimap has on a sharp screen. */
const SIDE = 512;
const HEIGHT = 300;
/** Seconds between two photos, however much is being built, and how many times longer than taking one the pause must be. */
const PAUSE = 8;
const SHARE = 40;

/** Photographs the whole map from straight above, north up, for the minimap. */
export class Aerial {
  readonly camera: Camera;
  photo: AerialPhoto | undefined;
  private readonly target = new RenderTarget(SIDE, SIDE, { depthBuffer: false });
  private readonly image = document.createElement("canvas");
  private stale = true;
  private wait = 0;
  private busy = false;

  constructor(metres: number) {
    const half = metres / 2;
    this.camera = new OrthographicCamera(-half, half, half, -half, 1, HEIGHT * 2);
    this.camera.position.set(half, HEIGHT, half);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(half, 0, half);
    this.camera.updateMatrixWorld(true);
    this.image.width = this.image.height = SIDE;
  }

  /** Something that stands on the map has changed. */
  touch(): void {
    this.stale = true;
  }

  due(seconds: number): boolean {
    this.wait -= seconds;
    return this.stale && !this.busy && this.wait <= 0;
  }

  /** Draws `scene` as it is. The pixels arrive some frames later, so that nothing waits for the graphics device. */
  async take(renderer: WebGPURenderer, scene: Scene): Promise<void> {
    this.stale = false;
    this.busy = true;
    const started = performance.now();
    renderer.setOutputRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setOutputRenderTarget(null);
    // Three.js goes on drawing into the last output otherwise, and the screen stands still.
    renderer.setRenderTarget(null);
    try {
      const bytes = await renderer.readRenderTargetPixelsAsync(this.target, 0, 0, SIDE, SIDE) as Uint8Array;
      const made = new ImageData(SIDE, SIDE);
      const row = SIDE * 4;
      // WebGL counts its rows from the bottom.
      const upward = renderer.coordinateSystem === WebGLCoordinateSystem;
      for (let y = 0; y < SIDE; y++) made.data.set(bytes.subarray(y * row, (y + 1) * row), (upward ? SIDE - 1 - y : y) * row);
      this.image.getContext("2d")!.putImageData(made, 0, 0);
      this.photo = { image: this.image, version: (this.photo?.version ?? 0) + 1 };
    } catch (error) {
      console.warn("The photo of the map did not arrive", error);
      this.stale = true;
    }
    this.wait = Math.max(PAUSE, (performance.now() - started) / 1000 * SHARE);
    this.busy = false;
  }

  dispose(): void {
    this.target.dispose();
  }
}
