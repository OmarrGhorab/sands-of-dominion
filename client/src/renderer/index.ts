import { ACESFilmicToneMapping, Color, DirectionalLight, HemisphereLight, Mesh, PCFShadowMap, Scene, Vector3, WebGPURenderer, type Material } from "three/webgpu";
import type { AerialPhoto, Bystander, Overlay, Pick, Placement, RenderStats, WorldRenderer } from "../game/contract";
import { hasMechanic } from "../game/mechanics";
import { detailOf, LEVELS, pixelRatio, type Quality } from "../game/quality";
import { records, type View } from "../game/view";
import { UNITS } from "../generated/data";
import { Feature, PlayerRecord, Relation, TICKS_PER_SECOND, ViewHeaderRecord } from "../generated/interface";
import { Aerial } from "./aerial";
import { Ambience } from "./ambience";
import { Atmosphere, SUN } from "./atmosphere";
import { Buildings } from "./buildings";
import { Debris } from "./debris";
import { Particles } from "./effects";
import { Firelight } from "./firelight";
import { Flames } from "./flames";
import { footDust } from "./emitters";
import { Ground } from "./ground";
import { Landscape } from "./landscape";
import { FigureLibrary } from "./figure";
import { ModelLibrary } from "./library";
import { Markers } from "./markers";
import { overlayColors } from "./overlays";
import { hitBox, hitGround } from "./picking";
import { Projectiles } from "./projectiles";
import { Rig } from "./rig";
import { clamp, METRES_PER_UNIT, TILE } from "./scale";
import { Scenery } from "./scenery";
import { createSurfaces, type Settings, type Stage } from "./stage";
import { Tracks } from "./tracks";
import { Units } from "./units";
import { Weather } from "./weather";

export interface RendererOptions {
  /** Skips the search for a backend. */
  backend?: "webgpu" | "webgl2";
  quality?: Quality;
  reducedMotion?: boolean;
  colorblind?: boolean;
  /** Share of the sharpness, from 0 to 1. Lets tests run where the processor has to draw. */
  sharpness?: number;
  film?: Film;
}

/** What is different when the world is filmed instead of played. Nothing is drawn for a player, and time passes only in `play`. */
export interface Film {
  /** Pixels. */
  width: number; height: number;
  camera(canvas: HTMLCanvasElement): Rig;
  air(size: number): Atmosphere;
  /** Returns what draws a picture, in place of the renderer itself. */
  develop(renderer: WebGPURenderer, scene: Scene): () => void;
}

/** `contract.ts` plus what the interface can use once the contract has it. */
export interface World extends WorldRenderer {
  readonly camera: Rig;
  /** Set to leave the graphics card to somebody else. The last picture stays. */
  resting: boolean;
  /** For a film: lets time pass, and draws what is there at the end of it unless it goes unseen. */
  play(seconds: number, seen?: boolean): void;
  /** Height in metres of the land, and of whatever stands on it there. */
  landAt(x: number, z: number): number;
  topAt(x: number, z: number): number;
}

/** Draws `View`s in WebGPU, or in WebGL 2 where that is missing. */
export async function createWorldRenderer(container: HTMLElement, options: RendererOptions = {}): Promise<World> {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  container.append(canvas);
  const world = new GameRenderer(container, canvas, options);
  try {
    await world.start();
  } catch (error) {
    world.dispose();
    throw error;
  }
  return world;
}

/** About how tall what grows or lies there is, in metres. */
const PLANTS: Partial<Record<number, number>> = { [Feature.palm]: 8.5, [Feature.tree]: 6.5, [Feature.ruin]: 4, [Feature.bush]: 1.2 };
/** Plants from this height on have a crown that hangs over the tiles around. */
const CROWN = 6;

/** The layers of one map. Lost with the GPU device and made again from the last views. */
interface Layers {
  air: Atmosphere;
  stage: Stage;
  landscape: Landscape;
  scenery: Scenery;
  buildings: Buildings;
  units: Units;
  particles: Particles;
  debris: Debris;
  projectiles: Projectiles;
  markers: Markers;
  weather: Weather;
  ambience: Ambience;
  aerial: Aerial;
}

class GameRenderer implements World {
  readonly camera: Rig;
  resting = false;
  readonly stats: RenderStats = { backend: "webgpu", fps: 0, frameMs: 0, drawCalls: 0, triangles: 0, units: 0, buildings: 0 };
  private renderer!: WebGPURenderer;
  private readonly scene = new Scene();
  private readonly sun = new DirectionalLight("#FFD08C", 4.4);
  private readonly sky = new HemisphereLight("#A9C4E6", "#C48F52", 1.5);
  private readonly settings: Settings;
  private library = new ModelLibrary();
  private figures = new FigureLibrary();
  private layers: Layers | undefined;
  private around: Mesh | undefined;
  private develop: (() => void) | undefined;
  private ground: Ground | undefined;
  private tracks = new Tracks();
  private readonly observer: ResizeObserver;
  private quality: Quality;
  private overlay: Overlay = "none";
  private lastView: View | undefined;
  private arrived = 0;
  private drawn = false;
  private before = 0;
  private overlayAge = 0;
  private slow = 0;
  private counted = 0;
  private countedFor = 0;
  private readonly sharpness: number;
  private disposed = false;
  private dust = 0;

  constructor(private readonly container: HTMLElement, readonly canvas: HTMLCanvasElement, private readonly options: RendererOptions) {
    this.camera = options.film?.camera(canvas) ?? new Rig(canvas);
    this.sharpness = options.sharpness ?? 1;
    this.quality = options.quality ?? "auto";
    this.settings = { ...detailOf(this.quality), reducedMotion: options.reducedMotion ?? false, colorblind: options.colorblind ?? false };
    this.camera.reducedMotion = this.settings.reducedMotion;
    this.scene.background = new Color("#1B140C");
    this.scene.add(this.sun, this.sun.target, this.sky);
    this.sun.castShadow = true;
    this.observer = new ResizeObserver(() => this.resize());
  }

  get loading(): boolean {
    return !this.drawn || this.library.loading || this.figures.loading;
  }

  get aerial(): AerialPhoto | undefined {
    return this.layers?.aerial.photo;
  }

  async start(): Promise<void> {
    await Promise.all([this.openDevice(this.options.backend === "webgl2"), this.library.open(), this.figures.open()]);
    this.observer.observe(this.container);
    this.resize();
  }

  // Views ----------------------------------------------------------------------------------------------------------------

  update(view: View): void {
    if (this.disposed) return;
    const now = this.options.film ? view.tick / TICKS_PER_SECOND : performance.now() / 1000;
    const arrival = this.arrived ? now - this.arrived : 0.1;
    this.arrived = now;
    const first = !this.ground || this.ground.size !== view.size;
    if (first) {
      this.ground = new Ground(view.size);
      this.camera.setGround(this.ground);
      this.tracks = new Tracks();
      this.closeLayers();
    }
    const ground = this.ground!;
    const changes = ground.apply(view);
    const layers = (this.layers ??= this.openLayers(ground));
    this.feed(layers, view, arrival, changes, first);
    this.lastView = view;
  }

  private feed(layers: Layers, view: View, arrival: number, changes: { tiles: number[]; surface: boolean }, first: boolean): void {
    const { words } = view;
    this.tracks.update(view, arrival);
    layers.landscape.apply(changes.tiles, changes.surface);
    layers.scenery.touch(changes.tiles);
    const moved = layers.buildings.apply(view);
    if (changes.surface) layers.buildings.reseat();
    if (moved || changes.tiles.length) layers.aerial.touch();
    if (moved) {
      layers.landscape.setOccupied(layers.buildings.tiles());
      layers.scenery.touch(layers.buildings.tiles());
    }
    layers.projectiles.apply(view, arrival);
    layers.air.setFog(view, first);
    const due = ViewHeaderRecord.weatherAt(words, 0);
    layers.weather.set(
      ViewHeaderRecord.season(words, 0), ViewHeaderRecord.weather(words, 0), hasMechanic(ViewHeaderRecord.options(words, 0), "weather"),
      due ? { weather: ViewHeaderRecord.weatherNext(words, 0), seconds: (due - view.tick) / TICKS_PER_SECOND } : undefined,
    );
    layers.air.night.value = ViewHeaderRecord.night(words, 0) / 255;
    layers.buildings.nights = ViewHeaderRecord.nightTurn(words, 0) > 0;
    layers.markers.viewer = view.viewer;
    let team = -1;
    const allies = new Set<number>();
    for (const at of records(view.players)) if (PlayerRecord.id(words, at) === view.viewer) team = PlayerRecord.team(words, at);
    for (const at of records(view.players)) if (PlayerRecord.team(words, at) === team || PlayerRecord.relation(words, at) === Relation.allied) allies.add(PlayerRecord.id(words, at));
    layers.markers.friendly = layers.ambience.friendly = (owner) => allies.has(owner);
    layers.ambience.look(view);
  }

  // Requests from the interface --------------------------------------------------------------------------------------------

  setSelection(units: ReadonlySet<number>, building: number | undefined): void {
    this.selection = { units, building };
    if (this.layers) { this.layers.markers.selected = units; this.layers.markers.building = building; }
  }
  private selection: { units: ReadonlySet<number>; building: number | undefined } = { units: new Set(), building: undefined };

  setPlacement(placement: Placement | undefined): void {
    this.layers?.markers.setPlacement(placement);
    this.layers?.landscape.setGrid(placement !== undefined);
  }

  setRally(point: { x: number; y: number } | undefined): void {
    this.layers?.markers.setRally(point);
  }

  showOrder(x: number, y: number, kind: "move" | "attack"): void {
    this.layers?.markers.order(x, y, kind);
  }

  setOverlay(overlay: Overlay): void {
    this.overlay = overlay;
    this.paintOverlay();
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    Object.assign(this.settings, detailOf(quality));
    this.applySettings();
  }

  setReducedMotion(reduced: boolean): void {
    this.settings.reducedMotion = reduced;
    this.camera.reducedMotion = reduced;
  }

  setColorblind(enabled: boolean): void {
    this.settings.colorblind = enabled;
    this.layers?.buildings.reseat();
    this.paintOverlay();
  }

  // Picking --------------------------------------------------------------------------------------------------------------

  pick(clientX: number, clientY: number): Pick | undefined {
    const { ground, layers, camera } = this;
    if (!ground || !layers) return undefined;
    const box = this.canvas.getBoundingClientRect();
    const [px, py] = [clientX - box.left, clientY - box.top];
    if (px < 0 || py < 0 || px > box.width || py > box.height) return undefined;
    const origin = new Vector3();
    const direction = new Vector3();
    camera.ray(px, py, origin, direction);
    const spot = hitGround(ground, origin, direction, 1200);
    if (!spot) return undefined;
    const edge = ground.size * 1024 - 1;
    const found: Pick = { x: clamp(Math.round(spot.x / METRES_PER_UNIT), 0, edge), y: clamp(Math.round(spot.z / METRES_PER_UNIT), 0, edge) };
    const groundDistance = spot.distanceTo(origin);

    const at = new Vector3();
    let nearest = Infinity;
    for (const track of this.tracks.all.values()) {
      if (track.gone >= 0 || !camera.sees(track.x, track.z, 6)) continue;
      const def = UNITS[track.kind]!;
      const [wide, tall] = def.class === "siege" ? [(def.radius ?? 0.8) * 1.5, 2.6] : def.class === "cavalry" || def.key === "caravan" ? [1.15, 3.2] : [0.5, 2.3];
      const foot = camera.project(track.x, track.y, track.z, at);
      const scale = 1 / camera.metresPerPixel;
      const [dx, dy] = [Math.abs(px - foot.x), foot.y - py];
      // A few pixels of slack keep distant soldiers clickable.
      if (dx > wide * scale + 4 || dy < -wide * scale * 0.5 - 4 || dy > tall * scale * 0.8 + 4) continue;
      const rank = foot.z + dx * 1e-5;
      if (rank < nearest) { nearest = rank; found.unit = track.id; }
    }
    let close = groundDistance + 0.5;
    for (const site of layers.buildings.sites.values()) {
      if (!camera.sees(site.cx, site.cz, 20)) continue;
      const [w, h] = [(site.w * TILE) / 2, (site.h * TILE) / 2];
      const t = hitBox(origin, direction, [site.cx - w, site.cy - 0.2, site.cz - h], [site.cx + w, site.cy + Math.max(0.3, layers.buildings.heightOf(site) * 0.94), site.cz + h]);
      if (t !== undefined && t < close) { close = t; found.building = site.id; }
    }
    return found;
  }

  pickRect(left: number, top: number, right: number, bottom: number): number[] {
    const box = this.canvas.getBoundingClientRect();
    const at = new Vector3();
    const found: number[] = [];
    for (const track of this.tracks.all.values()) {
      if (track.owner !== this.lastView?.viewer || track.gone >= 0) continue;
      this.camera.project(track.x, track.y + 0.9, track.z, at);
      const [x, y] = [at.x + box.left, at.y + box.top];
      if (x >= Math.min(left, right) && x <= Math.max(left, right) && y >= Math.min(top, bottom) && y <= Math.max(top, bottom)) found.push(track.id);
    }
    return found;
  }

  viewBounds(): readonly { x: number; y: number }[] {
    return this.camera.corners().map(({ x, z }) => ({ x: Math.round(x / METRES_PER_UNIT), y: Math.round(z / METRES_PER_UNIT) }));
  }

  bystanders(): readonly Bystander[] { return this.layers?.ambience.seen() ?? []; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.observer.disconnect();
    this.closeLayers();
    this.library.dispose();
    this.figures.dispose();
    this.sun.dispose();
    this.sky.dispose();
    void this.renderer?.setAnimationLoop(null);
    this.renderer?.dispose();
    this.canvas.remove();
  }

  // Device and layers ----------------------------------------------------------------------------------------------------

  private async openDevice(forceWebGL: boolean): Promise<void> {
    const renderer = new WebGPURenderer({ canvas: this.canvas, antialias: true, forceWebGL, powerPreference: "high-performance" });
    this.renderer = renderer;
    renderer.onDeviceLost = (info: { message?: string; reason?: string | null }) => {
      if (this.disposed || this.renderer !== renderer) return;
      console.warn("The graphics device was lost, starting again", info.message ?? "");
      void this.recover(renderer);
    };
    await renderer.init();
    if (this.disposed) { renderer.dispose(); return; }
    (this.stats as { backend: string }).backend = "isWebGPUBackend" in renderer.backend ? "webgpu" : "webgl2";
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    this.applySettings();
    // Glow and the like count their frames by the clock on the wall, which a film doesn't follow.
    if (this.options.film) { renderer.frameAutoUpdate = false; this.develop = this.options.film.develop(renderer, this.scene); }
    else await renderer.setAnimationLoop((time: number) => this.frame(time / 1000));
  }

  /** Everything on the GPU is gone. The last state of the world is not: tiles live in `Ground`, the rest in the last view. */
  private async recover(lost: WebGPURenderer): Promise<void> {
    const webgl = this.stats.backend === "webgl2";
    void lost.setAnimationLoop(null);
    this.closeLayers();
    if (webgl) await new Promise<void>((resolve) => this.canvas.addEventListener("webglcontextrestored", () => resolve(), { once: true }));
    if (this.disposed) return;
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    try {
      await this.openDevice(webgl);
    } catch (error) {
      console.error("The graphics device did not come back", error);
      return;
    }
    this.resize();
    const { ground, lastView } = this;
    if (!ground || !lastView) return;
    this.layers = this.openLayers(ground);
    this.feed(this.layers, lastView, 0.1, { tiles: [...ground.terrain.keys()], surface: true }, true);
  }

  private openLayers(ground: Ground): Layers {
    const air = this.options.film?.air(ground.size) ?? new Atmosphere(ground.size);
    if (air.sky) this.scene.backgroundNode = air.sky;
    this.around = air.around();
    if (this.around) this.scene.add(this.around);
    const stage: Stage = { scene: this.scene, air, ground, rig: this.camera, library: this.library, flames: new Flames(this.scene, air), firelight: new Firelight(air, this.camera), settings: this.settings, ...createSurfaces(air) };
    const particles = new Particles(this.scene, air);
    particles.load().catch((error: unknown) => console.warn("Effect sheets did not load", error));
    stage.flames.load().catch((error: unknown) => console.warn("The flame sheet did not load", error));
    const debris = new Debris(stage);
    const buildings = new Buildings(stage, particles, debris);
    const markers = new Markers(stage);
    markers.selected = this.selection.units;
    markers.building = this.selection.building;
    const scenery = new Scenery(stage, (x, y) => buildings.at(x, y) !== undefined);
    this.camera.moved = true;
    const ambience = new Ambience(stage, buildings, scenery, this.tracks, this.figures);
    const units = new Units(stage, this.tracks, this.figures);
    units.company = (track) => ambience.folk.company(track);
    return {
      air, stage, particles, debris, buildings, markers,
      landscape: new Landscape(this.scene, ground, air),
      scenery,
      units, ambience,
      projectiles: new Projectiles(stage, particles, debris),
      weather: new Weather(stage, particles),
      aerial: new Aerial(ground.size * TILE),
    };
  }

  private closeLayers(): void {
    const { layers } = this;
    if (!layers) return;
    this.layers = undefined;
    if (this.around) {
      this.scene.remove(this.around);
      this.around.geometry.dispose();
      (this.around.material as Material).dispose();
    }
    for (const layer of [layers.landscape, layers.scenery, layers.buildings, layers.units, layers.particles, layers.debris, layers.projectiles, layers.markers, layers.weather, layers.ambience, layers.aerial, layers.stage.flames, layers.stage.firelight, layers.air]) layer.dispose();
    for (const surface of [layers.stage.unitSurface, layers.stage.stillSurface, layers.stage.ghostSurface]) surface.dispose();
  }

  private applySettings(): void {
    // WebGPU promises 8192, WebGL 2 on old hardware half or a quarter of it.
    const { gl } = this.renderer.backend as { gl?: WebGL2RenderingContext };
    const shadows = Math.min(this.settings.shadows, (gl?.getParameter(gl.MAX_TEXTURE_SIZE) as number | undefined) ?? 8192);
    if (this.sun.shadow.mapSize.x !== shadows) {
      this.sun.shadow.mapSize.setScalar(shadows);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.layers?.scenery.redo();
    this.layers?.buildings.reseat();
    this.resize();
  }

  private resize(): void {
    if (!this.renderer || this.disposed) return;
    const { film } = this.options;
    const width = Math.max(1, film?.width ?? this.container.clientWidth);
    const height = Math.max(1, film?.height ?? this.container.clientHeight);
    this.renderer.setPixelRatio(film ? 1 : this.sharpness * pixelRatio(this.settings.sharpness, devicePixelRatio));
    this.renderer.setSize(width, height, false);
    this.camera.resize(width, height);
  }

  // Frames ---------------------------------------------------------------------------------------------------------------

  private frame(now: number): void {
    const real = this.before ? now - this.before : 1 / 60;
    this.before = now;
    if (this.resting) return;
    const started = performance.now();
    // After a hidden tab or a stall the world carries on; it does not fast-forward.
    const seconds = clamp(real, 0, 0.1);
    this.play(seconds);
    const { layers, ground } = this;
    if (!layers || !ground) return;
    if (!this.loading && layers.aerial.due(seconds)) this.photograph(layers, ground);
    this.measure(real, performance.now() - started);
  }

  play(seconds: number, seen = true): void {
    this.camera.advance(seconds);
    const { layers, ground, camera } = this;
    if (!layers || !ground) return;
    const { air } = layers;
    air.advance(seconds, camera.camera);
    layers.weather.update(seconds);
    if (camera.moved) { this.aimSun(camera.center, clamp(camera.reach * 1.06 + 6, 20, 190)); layers.landscape.cull((x, z, radius) => camera.sees(x, z, radius)); }
    this.tracks.advance(seconds, (x, z) => this.standAt(x, z));
    layers.stage.flames.begin();
    layers.stage.firelight.begin();
    layers.buildings.update(seconds);
    layers.scenery.update();
    layers.ambience.update(seconds, layers.units.drawn);
    const shown = layers.units.update(seconds);
    this.kickDust(seconds, shown);
    layers.projectiles.update(seconds);
    layers.stage.flames.end();
    layers.debris.update(seconds);
    if (!this.options.film) layers.markers.update(seconds, shown, layers.buildings, layers.projectiles);
    layers.particles.update();
    camera.moved = false;
    this.overlayAge += seconds;
    if (this.overlay !== "none" && this.overlayAge > 1) this.paintOverlay();
    if (!seen) return;
    if (air.night.value > 0) layers.stage.firelight.render(this.renderer);
    if (this.develop) { this.renderer.updateFrame(seconds); this.develop(); }
    else this.renderer.render(this.scene, camera.camera);
    this.drawn = true;
  }

  landAt(x: number, z: number): number { return this.ground?.topAt(x, z) ?? 0; }

  topAt(x: number, z: number): number {
    const { ground, layers } = this;
    if (!ground || !layers) return 0;
    const [tx, ty] = [(x / TILE) | 0, (z / TILE) | 0];
    const site = layers.buildings.at(tx, ty);
    if (site) return ground.topAt(x, z) + layers.buildings.heightOf(site);
    let plant = PLANTS[ground.feature[ground.tileAt(tx, ty)]!] ?? 0;
    for (let y = ty - 1; y <= ty + 1; y++) for (let at = tx - 1; at <= tx + 1; at++) {
      const beside = PLANTS[ground.feature[ground.tileAt(at, y)]!] ?? 0;
      if (beside >= CROWN) plant = Math.max(plant, beside);
    }
    return ground.topAt(x, z) + plant;
  }

  /** Sets everything up for a look from above, and leaves it to the next frame to set it back. */
  private photograph(layers: Layers, ground: Ground): void {
    const { camera, scene } = this;
    const { air, aerial, landscape, stage } = layers;
    const hidden = scene.children.filter((one) => one instanceof Mesh && one.visible && one.material !== stage.stillSurface && !landscape.owns(one));
    const middle = ground.size * TILE / 2;
    camera.aloft = camera.moved = true;
    air.aloft.value = 1;
    air.advance(0, aerial.camera);
    this.aimSun({ x: middle, z: middle }, middle * Math.SQRT2);
    landscape.cull(() => true);
    layers.scenery.update();
    layers.buildings.update(0);
    for (const one of hidden) one.visible = false;
    void aerial.take(this.renderer, scene);
    for (const one of hidden) one.visible = true;
    air.aloft.value = 0;
    camera.aloft = false;
  }

  /** People wade: they stand on the river bed but no deeper than their belts. */
  private standAt(x: number, z: number): number {
    const ground = this.ground!;
    return Math.max(ground.heightAt(x, z), ground.waterAt(x, z) - 0.75);
  }

  private kickDust(seconds: number, shown: ReturnType<Units["update"]>): void {
    const { layers, settings, ground } = this;
    if (!layers || !ground || this.camera.currentZoom < 0.45) return;
    this.dust += seconds * 9 * settings.particles;
    if (this.dust < 1) return;
    this.dust = 0;
    const share = Math.min(1, 50 / Math.max(1, shown.length));
    for (const track of shown) {
      if (track.gait < 0.5 || Math.random() > share || ground.isWater((track.x / TILE) | 0, (track.z / TILE) | 0)) continue;
      const fast = clamp((track.speed - 2) / 4, 0, 1);
      const heavy = UNITS[track.kind]!.class === "siege" ? 0.3 : 0;
      if (fast + heavy > 0.05 || Math.random() < 0.25) footDust(layers.particles, track.x, track.y, track.z, fast + heavy);
    }
  }

  /** One shadow map over what is on screen, moved in whole texels so that edges stand still while the camera pans. */
  private aimSun(over: { readonly x: number; readonly z: number }, reach: number): void {
    const { sun } = this;
    const box = sun.shadow.camera;
    const away = Math.max(260, reach * 1.1);
    if (Math.abs(box.right - reach) > reach * 0.001) {
      Object.assign(box, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: away * 2 });
      box.updateProjectionMatrix();
    }
    const texel = (reach * 2) / this.settings.shadows;
    const side = new Vector3(0, 1, 0).cross(SUN).normalize();
    const up = SUN.clone().cross(side);
    const center = new Vector3(over.x, 0, over.z);
    const [a, b] = [center.dot(side), center.dot(up)];
    center.addScaledVector(side, Math.round(a / texel) * texel - a).addScaledVector(up, Math.round(b / texel) * texel - b);
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(SUN, away);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = texel * 1.6;
    sun.shadow.radius = 1.6;
  }

  private paintOverlay(): void {
    const { layers, ground, lastView } = this;
    this.overlayAge = 0;
    if (!layers || !ground || !lastView) return;
    let player: { words: Int32Array; at: number } | undefined;
    for (const at of records(lastView.players)) if (PlayerRecord.id(lastView.words, at) === lastView.viewer) player = { words: lastView.words, at };
    layers.landscape.setOverlay(overlayColors(this.overlay, ground, layers.buildings, lastView.viewer, player, this.settings.colorblind));
  }

  private measure(real: number, cpu: number): void {
    const { stats, renderer, layers } = this;
    const { render } = renderer.info;
    // Frames over time, because an average of rates hides the slow frames.
    this.counted++;
    this.countedFor += real;
    if (this.countedFor >= 0.5) { stats.fps = this.counted / this.countedFor; this.counted = this.countedFor = 0; }
    stats.frameMs = stats.frameMs * 0.9 + cpu * 0.1;
    stats.drawCalls = render.drawCalls;
    stats.triangles = render.triangles;
    stats.units = layers?.units.drawn ?? 0;
    stats.buildings = layers?.buildings.drawn ?? 0;
    if (this.quality !== "auto" || this.loading) return;
    this.slow = clamp(this.slow + (real > 1 / 45 ? 1 : real < 1 / 57 ? -0.5 : 0), -240, 60);
    const ratio = this.settings.sharpness;
    // Sharpness is the cheapest thing to trade for speed, and the least noticed. Shadows, plants and smoke go last and stay
    // that way, or a machine at the limit would switch back and forth.
    if (this.slow >= 60 && ratio > 0.6) { this.settings.sharpness = Math.max(0.6, ratio - 0.1); this.slow = 0; this.resize(); }
    else if (this.slow >= 60 && this.settings.shadows > LEVELS.low.shadows) { Object.assign(this.settings, LEVELS.low, { sharpness: ratio }); this.slow = 0; this.applySettings(); }
    else if (this.slow <= -240 && ratio < 1.5) { this.settings.sharpness = ratio + 0.1; this.slow = 0; this.resize(); }
  }
}

