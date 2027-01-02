import { OrthographicCamera, Vector3 } from "three/webgpu";
import { TILT, ZOOM, type CameraRig } from "../game/contract";
import type { Ground } from "./ground";
import { clamp, METRES_PER_UNIT, mix, TILE } from "./scale";

/** Metres of view height at zoom 1. */
const VIEW_HEIGHT = 58;
/** The middle of the screen stays this far from the end of the land, as a share of the height that is in view. */
const INSET = 0.35;
const DISTANCE = 400;

/** An orthographic isometric camera that looks across the corners of the tiles and glides to where it was told to look. */
export class Rig implements CameraRig {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, DISTANCE * 2);
  reducedMotion = false;
  farthest: number = ZOOM.far;
  /** Called with each frame's movement, to redo culling only when needed. */
  moved = true;
  /** Set while the whole map is photographed from above: everything counts as in view, and as far away. */
  aloft = false;
  private width = 1;
  private height = 1;
  private at = { x: 0, z: 0, y: 0, zoom: ZOOM.usual as number, turn: 0, tilt: TILT.usual as number };
  private goal = { x: 0, z: 0, zoom: ZOOM.usual as number, turn: 0, tilt: TILT.usual as number };
  /** Ground point that a zoom keeps under the pointer, with the pointer's offset from the center in pixels. */
  private anchor: { x: number; z: number; dx: number; dy: number } | undefined;
  private ground: Ground | undefined;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  get x(): number { return this.at.x / METRES_PER_UNIT; }
  get y(): number { return this.at.z / METRES_PER_UNIT; }
  get zoom(): number { return this.goal.zoom; }
  get rotation(): number { return ((this.goal.turn % 4) + 4) % 4; }
  get tilt(): number { return this.goal.tilt; }
  set tilt(degrees: number) { this.anchor = undefined; this.goal.tilt = clamp(degrees, TILT.flat, TILT.steep); }
  /** Where the camera is now, in metres. */
  get center(): { readonly x: number; readonly y: number; readonly z: number } { return this.at; }
  get currentZoom(): number { return this.aloft ? 0 : this.at.zoom; }
  get metresPerPixel(): number { return VIEW_HEIGHT / this.at.zoom / this.height; }

  setGround(ground: Ground): void {
    this.ground = ground;
    if (this.at.x === 0 && this.at.z === 0) this.moveTo(ground.size * 512, ground.size * 512, true);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.place();
  }

  moveTo(x: number, y: number, immediate = false): void {
    this.anchor = undefined;
    this.goal.x = x * METRES_PER_UNIT;
    this.goal.z = y * METRES_PER_UNIT;
    this.bound();
    if (immediate || this.reducedMotion) { this.at.x = this.goal.x; this.at.z = this.goal.z; this.place(); }
  }

  pan(dx: number, dy: number): void {
    this.anchor = undefined;
    const [x, z] = this.groundOffset(dx, dy, this.goal.zoom, this.goal.turn);
    this.goal.x += x;
    this.goal.z += z;
    this.bound();
  }

  zoomBy(factor: number, clientX?: number, clientY?: number): void {
    if (clientX !== undefined && clientY !== undefined) {
      const box = this.canvas.getBoundingClientRect();
      const dx = clientX - box.left - box.width / 2;
      const dy = clientY - box.top - box.height / 2;
      const [x, z] = this.groundOffset(dx, dy, this.at.zoom, this.at.turn);
      this.anchor = { x: this.at.x + x, z: this.at.z + z, dx, dy };
    } else this.anchor = undefined;
    this.goal.zoom = clamp(this.goal.zoom * factor, this.farthest, ZOOM.near);
    if (!this.anchor) this.bound();
  }

  rotateBy(quarterTurns: number): void {
    this.anchor = undefined;
    this.goal.turn = quarterTurns > 0 ? Math.floor(this.goal.turn + quarterTurns) : Math.ceil(this.goal.turn + quarterTurns);
  }

  turnBy(quarterTurns: number): void {
    this.anchor = undefined;
    this.goal.turn += quarterTurns;
  }

  straighten(): void {
    this.anchor = undefined;
    this.goal.turn = Math.round(this.goal.turn / 4) * 4;
  }

  advance(seconds: number): void {
    const { at, goal } = this;
    const ease = this.reducedMotion ? 1 : 1 - Math.exp(-seconds * 11);
    const before = [at.x, at.y, at.z, at.zoom, at.turn, at.tilt];
    at.zoom = Math.abs(goal.zoom - at.zoom) < 0.0005 ? goal.zoom : mix(at.zoom, goal.zoom, ease);
    at.turn = Math.abs(goal.turn - at.turn) < 0.0005 ? goal.turn : mix(at.turn, goal.turn, this.reducedMotion ? 1 : 1 - Math.exp(-seconds * 8));
    at.tilt = Math.abs(goal.tilt - at.tilt) < 0.01 ? goal.tilt : mix(at.tilt, goal.tilt, ease);
    if (this.anchor) {
      const [x, z] = this.groundOffset(this.anchor.dx, this.anchor.dy, at.zoom, at.turn);
      goal.x = at.x = this.anchor.x - x;
      goal.z = at.z = this.anchor.z - z;
      this.bound(at.zoom);
      at.x = goal.x;
      at.z = goal.z;
      if (at.zoom === goal.zoom) this.anchor = undefined;
    } else {
      at.x = Math.abs(goal.x - at.x) < 0.002 ? goal.x : mix(at.x, goal.x, ease);
      at.z = Math.abs(goal.z - at.z) < 0.002 ? goal.z : mix(at.z, goal.z, ease);
    }
    const level = this.ground ? Math.max(0, this.ground.topAt(at.x, at.z)) : 0;
    at.y = Math.abs(level - at.y) < 0.01 ? level : mix(at.y, level, Math.min(1, ease * 0.4));
    const after = [at.x, at.y, at.z, at.zoom, at.turn, at.tilt];
    if (after.some((value, i) => value !== before[i])) this.place();
  }

  /** Scene position to CSS pixels inside the canvas. */
  project(x: number, y: number, z: number, out = new Vector3()): Vector3 {
    out.set(x, y, z).project(this.camera);
    return out.set((out.x * 0.5 + 0.5) * this.width, (0.5 - out.y * 0.5) * this.height, out.z);
  }

  /** The line of sight under a pixel: a point on it and its direction. */
  ray(px: number, py: number, origin: Vector3, direction: Vector3): void {
    origin.set((px / this.width) * 2 - 1, 1 - (py / this.height) * 2, 0.5).unproject(this.camera);
    this.camera.getWorldDirection(direction);
    // The two backends disagree on depth, so the start is set by distance: level with the camera.
    origin.addScaledVector(direction, -direction.dot(origin.clone().sub(this.camera.position)));
  }

  /** Whether a circle on the ground can touch the screen. Tall things need a larger radius. */
  sees(x: number, z: number, radius: number): boolean {
    if (this.aloft) return true;
    const turn = this.azimuth(this.at.turn);
    const dx = x - this.at.x;
    const dz = z - this.at.z;
    const across = dx * Math.cos(turn) - dz * Math.sin(turn);
    const along = dx * Math.sin(turn) + dz * Math.cos(turn);
    const half = VIEW_HEIGHT / this.at.zoom / 2;
    if (Math.abs(across) > (half * this.width) / this.height + radius) return false;
    // Ground above the level that the camera looks at stands higher on the screen, so a hill below the lower edge reaches into view.
    const shift = 1 / Math.tan((this.at.tilt * Math.PI) / 180);
    const below = Math.max(0, (this.ground?.highest ?? 0) - this.at.y) * shift;
    const above = this.at.y * shift;
    return along < half / this.steepness + radius + below && along > -half / this.steepness - radius - above;
  }

  /** Radius of a circle around the center that holds everything on screen. */
  get reach(): number {
    const half = VIEW_HEIGHT / this.at.zoom / 2;
    return Math.hypot((half * this.width) / this.height, half / this.steepness);
  }

  /** Ground corners of the screen in metres, clockwise from the top left. */
  corners(): { x: number; z: number }[] {
    const w = this.width / 2;
    const h = this.height / 2;
    return ([[-w, -h], [w, -h], [w, h], [-w, h]] as const).map(([dx, dy]) => {
      const [x, z] = this.groundOffset(dx, dy, this.at.zoom, this.at.turn);
      return { x: this.at.x + x, z: this.at.z + z };
    });
  }

  /** How much of its true length a distance away from the camera keeps on screen. */
  private get steepness(): number { return Math.sin((this.at.tilt * Math.PI) / 180); }

  private azimuth(turn: number): number {
    return Math.PI / 4 + (turn * Math.PI) / 2;
  }

  /** Ground distance in metres covered by a distance on the screen. */
  private groundOffset(dx: number, dy: number, zoom: number, turn: number): [x: number, z: number] {
    const scale = VIEW_HEIGHT / zoom / this.height;
    const across = dx * scale;
    const along = (dy * scale) / this.steepness;
    const a = this.azimuth(turn);
    return [across * Math.cos(a) + along * Math.sin(a), -across * Math.sin(a) + along * Math.cos(a)];
  }

  private bound(zoom = this.goal.zoom): void {
    if (!this.ground) return;
    const edge = this.ground.size * TILE;
    const inset = Math.min(edge / 2, (VIEW_HEIGHT / zoom) * INSET);
    this.goal.x = clamp(this.goal.x, inset, edge - inset);
    this.goal.z = clamp(this.goal.z, inset, edge - inset);
  }

  private place(): void {
    const half = VIEW_HEIGHT / this.at.zoom / 2;
    const wide = (half * this.width) / this.height;
    Object.assign(this.camera, { left: -wide, right: wide, top: half, bottom: -half });
    this.camera.updateProjectionMatrix();
    const a = this.azimuth(this.at.turn);
    const flat = Math.cos((this.at.tilt * Math.PI) / 180) * DISTANCE;
    this.camera.position.set(this.at.x + Math.sin(a) * flat, this.at.y + this.steepness * DISTANCE, this.at.z + Math.cos(a) * flat);
    this.camera.lookAt(this.at.x, this.at.y, this.at.z);
    this.camera.updateMatrixWorld(true);
    this.moved = true;
  }
}
