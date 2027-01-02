import type { Quality } from "./quality";
import type { View } from "./view";

/** A running match, local or online. The renderer and the interface never know which. */
export interface GameLink {
  /** Called for every view, in tick order. The first one holds every tile. Returns the unsubscribe function. */
  onView(listener: (view: View) => void): () => void;
  /** Sends command words (see docs/SIMULATION_DESIGN.md) and resolves to a `Reject` code. */
  send(words: readonly number[]): Promise<number>;
  /** An `InspectRecord` of an own building, or undefined. */
  inspect(building: number): Promise<Int32Array | undefined>;
  /** The `Reject` code for a placement preview. */
  checkBuild(kind: number, x: number, y: number, rotation: number): Promise<number>;
  close(): void;
}

/** What lies under a screen position. `x` and `y` are simulation units on the ground. */
export interface Pick { unit?: number; building?: number; x: number; y: number }

export interface Placement {
  kind: number;
  rotation: number;
  /** North-west tiles of each copy, with whether it may be built there. */
  tiles: readonly { x: number; y: number; allowed: boolean }[];
}

export type Overlay = "none" | "fertility" | "water" | "happiness" | "height" | "defense";

/** A townsperson or an animal that lives on screen only and that the rules don't know. The place is in simulation units. */
export interface Bystander { key: string; /** What it is doing, when that is more than standing or walking. */ act?: string | undefined; x: number; y: number }

/** Draws views. Owns the canvas, the camera and all effects. Knows nothing about rules, menus or input bindings. */
export interface WorldRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly camera: CameraRig;
  readonly stats: RenderStats;
  /** True until the first picture stands and its models have arrived. */
  readonly loading: boolean;
  /** The latest picture of the whole map from straight above. Undefined until one has been taken, and where nothing draws the land. */
  readonly aerial: AerialPhoto | undefined;
  update(view: View): void;
  setSelection(units: ReadonlySet<number>, building: number | undefined): void;
  setPlacement(placement: Placement | undefined): void;
  /** Flag at the rally point of the selected building, in simulation units. */
  setRally(point: { x: number; y: number } | undefined): void;
  /** Marks where an order went. */
  showOrder(x: number, y: number, kind: "move" | "attack"): void;
  setOverlay(overlay: Overlay): void;
  setQuality(quality: Quality): void;
  setReducedMotion(reduced: boolean): void;
  setColorblind(enabled: boolean): void;
  pick(clientX: number, clientY: number): Pick | undefined;
  /** Own units inside a screen rectangle. */
  pickRect(left: number, top: number, right: number, bottom: number): number[];
  /** Ground corners of the visible area, for the minimap. */
  viewBounds(): readonly { x: number; y: number }[];
  /** Who can be seen now, for the ears. */
  bystanders(): readonly Bystander[];
  dispose(): void;
}

/** North is up. It holds the land and the buildings that the player knows, and nobody who moves. */
export interface AerialPhoto {
  /** Square. The same canvas every time. */
  readonly image: HTMLCanvasElement;
  /** Higher with every new picture. */
  readonly version: number;
}

/** How steeply the camera may look down, in degrees above the horizon. */
export const TILT = { flat: 28, usual: 30, steep: 65 } as const;

/** How close the camera is: at 1, 58 metres fit into the height of the screen. */
export const ZOOM = { near: 4, usual: 1.1, far: 0.8, whole: 0.22 } as const;

export interface CameraRig {
  /** Ground point at the center of the screen, in simulation units. */
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  /** The smallest zoom. A player stays close to the land; who watches or edits may see all of it. */
  farthest: number;
  /** Quarter turns, with a part of one while the player turns it by hand. */
  readonly rotation: number;
  /** Degrees above the horizon, kept within `TILT`. */
  tilt: number;
  moveTo(x: number, y: number, immediate?: boolean): void;
  /** Screen-relative pan in pixels. */
  pan(dx: number, dy: number): void;
  /** Multiplies the zoom, keeping the ground under the pointer in place when given. */
  zoomBy(factor: number, clientX?: number, clientY?: number): void;
  /** On to the next quarter that way, which a turn by hand may have left. */
  rotateBy(quarterTurns: number): void;
  turnBy(quarterTurns: number): void;
  /** Back to the side that every match starts from. */
  straighten(): void;
}

export interface RenderStats {
  backend: "webgpu" | "webgl2";
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  units: number;
  buildings: number;
}
