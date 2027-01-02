import { TILT, type CameraRig, type Pick, type Placement, type RenderStats, type WorldRenderer } from "../src/game/contract";
import { records, type View } from "../src/game/view";
import { BUILDINGS, UNITS } from "../src/generated/data";
import { BuildingRecord, TileRecord, UnitRecord, UNITS_PER_TILE } from "../src/generated/interface";
import { FULL } from "../src/input/model";

/** Stands in for the real renderer: flat ground and blocks in the same projection, with working camera and picking. */
const GROUND = ["#d5b274", "#c9a262", "#a3a457", "#7d8f43", "#b39a74", "#8d7353", "#58a8ac", "#2f8c9c", "#246f83", "#b9935a"];
const OWNERS = ["#9f3030", "#2b5d8c", "#d1a32f", "#3f7d4a"];
const TILE = 34;

export class Stage implements WorldRenderer {
  readonly canvas = document.createElement("canvas");
  readonly stats: RenderStats = { backend: "webgl2", fps: 60, frameMs: 4, drawCalls: 3, triangles: 0, units: 0, buildings: 0 };
  readonly loading = false;
  readonly aerial = undefined;
  readonly camera: CameraRig;
  #x = 46 * UNITS_PER_TILE;
  #y = 52 * UNITS_PER_TILE;
  #zoom = 1;
  #turn = 0;
  #view: View | undefined;
  #tiles = new Map<number, number>();
  #units: ReadonlySet<number> = new Set();
  #building: number | undefined;
  #placement: Placement | undefined;
  #marks: { x: number; y: number; kind: string; at: number }[] = [];
  #frame = 0;
  readonly #abort = new AbortController();

  constructor(host: HTMLElement) {
    host.prepend(this.canvas);
    const stage = this;
    this.camera = {
      get x() { return stage.#x; }, get y() { return stage.#y; }, get zoom() { return stage.#zoom; }, get rotation() { return stage.#turn; },
      moveTo: (x, y) => { this.#x = x; this.#y = y; },
      pan: (dx, dy) => { const at = this.#ground(innerWidth / 2 + dx, innerHeight / 2 + dy); this.#x = at.x; this.#y = at.y; },
      zoomBy: (factor, clientX = innerWidth / 2, clientY = innerHeight / 2) => { const before = this.#ground(clientX, clientY); this.#zoom = Math.max(this.camera.farthest, Math.min(3, this.#zoom * factor)); const after = this.#ground(clientX, clientY); this.#x += before.x - after.x; this.#y += before.y - after.y; },
      tilt: TILT.usual,
      rotateBy: (turns) => { this.#turn = (this.#turn + turns + 4) % 4; },
      turnBy: (turns) => { this.#turn = (this.#turn + turns + 4) % 4; },
      straighten: () => { this.#turn = 0; },
      farthest: 0.4,
    };
    const fit = (): void => { this.canvas.width = innerWidth; this.canvas.height = innerHeight; };
    addEventListener("resize", fit, { signal: this.#abort.signal });
    fit();
    const draw = (): void => { this.#draw(); this.#frame = requestAnimationFrame(draw); };
    draw();
  }

  update(view: View): void { this.#view = view; for (const at of records(view.tiles)) this.#tiles.set(TileRecord.index(view.words, at), view.words[at + 1]!); this.stats.units = view.units.count; this.stats.buildings = view.buildings.count; }
  setSelection(units: ReadonlySet<number>, building: number | undefined): void { this.#units = units; this.#building = building; }
  setPlacement(placement: Placement | undefined): void { this.#placement = placement; }
  showOrder(x: number, y: number, kind: "move" | "attack"): void { this.#marks.push({ x, y, kind, at: performance.now() }); }
  setRally(): void {}
  setOverlay(): void {}
  setQuality(): void {}
  setReducedMotion(): void {}
  setColorblind(): void {}
  dispose(): void { cancelAnimationFrame(this.#frame); this.#abort.abort(); this.canvas.remove(); }

  /** Where a unit stands on screen, for tests. */
  place(x: number, y: number): { x: number; y: number } {
    let dx = (x - this.#x) / UNITS_PER_TILE;
    let dy = (y - this.#y) / UNITS_PER_TILE;
    for (let i = 0; i < this.#turn; i++) [dx, dy] = [-dy, dx];
    const s = TILE * this.#zoom;
    return { x: innerWidth / 2 + (dx - dy) * s * 0.7, y: innerHeight / 2 + (dx + dy) * s * 0.38 };
  }
  #ground(clientX: number, clientY: number): { x: number; y: number } {
    const s = TILE * this.#zoom;
    const across = (clientX - innerWidth / 2) / (s * 0.7);
    const down = (clientY - innerHeight / 2) / (s * 0.38);
    let dx = (across + down) / 2;
    let dy = (down - across) / 2;
    for (let i = 0; i < this.#turn; i++) [dx, dy] = [dy, -dx];
    return { x: Math.round(this.#x + dx * UNITS_PER_TILE), y: Math.round(this.#y + dy * UNITS_PER_TILE) };
  }
  pick(clientX: number, clientY: number): Pick | undefined {
    const view = this.#view;
    if (!view) return undefined;
    const ground = this.#ground(clientX, clientY);
    let unit: number | undefined;
    let nearest = 14;
    for (const at of records(view.units)) {
      const spot = this.place(UnitRecord.x(view.words, at), UnitRecord.y(view.words, at));
      const distance = Math.hypot(spot.x - clientX, spot.y - 7 - clientY);
      if (distance < nearest) { nearest = distance; unit = UnitRecord.id(view.words, at); }
    }
    let building: number | undefined;
    for (const at of records(view.buildings)) {
      const [w, d] = this.#extent(view, at);
      const [x, y] = [ground.x / UNITS_PER_TILE - BuildingRecord.x(view.words, at), ground.y / UNITS_PER_TILE - BuildingRecord.y(view.words, at)];
      if (x >= 0 && y >= 0 && x < w && y < d) building = BuildingRecord.id(view.words, at);
    }
    return { ...ground, ...(unit === undefined ? {} : { unit }), ...(building === undefined ? {} : { building }) };
  }
  pickRect(left: number, top: number, right: number, bottom: number): number[] {
    const view = this.#view;
    if (!view) return [];
    return [...records(view.units)].filter((at) => { const spot = this.place(UnitRecord.x(view.words, at), UnitRecord.y(view.words, at)); return UnitRecord.owner(view.words, at) === view.viewer && spot.x >= left && spot.x <= right && spot.y >= top && spot.y <= bottom; }).map((at) => UnitRecord.id(view.words, at));
  }
  bystanders(): readonly [] { return []; }
  viewBounds(): readonly { x: number; y: number }[] { return [this.#ground(0, 0), this.#ground(innerWidth, 0), this.#ground(innerWidth, innerHeight), this.#ground(0, innerHeight)]; }

  #extent(view: View, at: number): readonly [number, number] { const [w, d] = BUILDINGS[BuildingRecord.kind(view.words, at)]!.size; return BuildingRecord.rotation(view.words, at) % 2 ? [d, w] : [w, d]; }

  #draw(): void {
    const view = this.#view;
    const pen = this.canvas.getContext("2d")!;
    pen.fillStyle = "#1b1710";
    pen.fillRect(0, 0, innerWidth, innerHeight);
    if (!view) return;
    const size = view.size;
    const shape = (points: readonly { x: number; y: number }[], color: string): void => { pen.fillStyle = color; pen.beginPath(); for (const point of points) pen.lineTo(point.x, point.y); pen.closePath(); pen.fill(); };
    const quad = (x: number, y: number, w: number, d: number): { x: number; y: number }[] => ([[x, y], [x + w, y], [x + w, y + d], [x, y + d]] as const).map(([px, py]) => this.place(px * UNITS_PER_TILE, py * UNITS_PER_TILE));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const middle = this.place((x + 0.5) * UNITS_PER_TILE, (y + 0.5) * UNITS_PER_TILE);
      if (middle.x < -50 || middle.y < -50 || middle.x > innerWidth + 50 || middle.y > innerHeight + 50) continue;
      const data = this.#tiles.get(y * size + x) ?? 0;
      shape(quad(x - 0.02, y - 0.02, 1.04, 1.04), GROUND[data & 255]!);
      if ((data >> 16) & 255) { pen.fillStyle = (data & 255) === 4 ? "#8a7a63" : "#3f6a35"; pen.beginPath(); pen.arc(middle.x, middle.y - 9, 11, 0, 7); pen.fill(); }
    }
    for (const at of [...records(view.buildings)].sort((a, b) => BuildingRecord.x(view.words, a) + BuildingRecord.y(view.words, a) - BuildingRecord.x(view.words, b) - BuildingRecord.y(view.words, b))) {
      const def = BUILDINGS[BuildingRecord.kind(view.words, at)]!;
      const [w, d] = this.#extent(view, at);
      const base = quad(BuildingRecord.x(view.words, at) + 0.05, BuildingRecord.y(view.words, at) + 0.05, w - 0.1, d - 0.1);
      const tall = (def.role === "farm" ? 0.1 : def.height ?? 1.6) * TILE * 0.42 * this.#zoom * (BuildingRecord.progress(view.words, at) / FULL);
      const roof = base.map(({ x, y }) => ({ x, y: y - tall }));
      const lowest = [...base].sort((a, b) => b.y - a.y)[0]!;
      const order = base.indexOf(lowest);
      for (const [step, color] of [[1, "#a57f4c"], [3, "#8a673b"]] as const) { const next = (order + step) % 4; shape([base[order]!, base[next]!, roof[next]!, roof[order]!], color); }
      shape(roof, def.role === "farm" ? "#c79a35" : "#d9b981");
      if (BuildingRecord.id(view.words, at) === this.#building) { pen.strokeStyle = "#f0ce85"; pen.lineWidth = 3; pen.stroke(); }
    }
    for (const at of records(view.units)) {
      const spot = this.place(UnitRecord.x(view.words, at), UnitRecord.y(view.words, at));
      if (this.#units.has(UnitRecord.id(view.words, at))) { pen.strokeStyle = "#f0ce85"; pen.lineWidth = 2; pen.beginPath(); pen.ellipse(spot.x, spot.y, 10, 5, 0, 0, 7); pen.stroke(); }
      const mounted = UNITS[UnitRecord.kind(view.words, at)]!.class === "cavalry";
      pen.fillStyle = OWNERS[UnitRecord.owner(view.words, at)] ?? "#8c8271";
      pen.beginPath(); pen.ellipse(spot.x, spot.y - 7, mounted ? 7 : 4, 8, 0, 0, 7); pen.fill();
      pen.fillStyle = "#3a2b1b"; pen.beginPath(); pen.arc(spot.x, spot.y - 16, 3, 0, 7); pen.fill();
    }
    if (this.#placement) {
      const [w, d] = BUILDINGS[this.#placement.kind]!.size;
      for (const tile of this.#placement.tiles) shape(quad(tile.x, tile.y, this.#placement.rotation % 2 ? d : w, this.#placement.rotation % 2 ? w : d), tile.allowed ? "#6fa05a99" : "#b54b3d99");
    }
    this.#marks = this.#marks.filter(({ at }) => performance.now() - at < 700);
    for (const mark of this.#marks) { const spot = this.place(mark.x, mark.y); pen.strokeStyle = mark.kind === "attack" ? "#e2705f" : "#f0ce85"; pen.lineWidth = 3; pen.beginPath(); pen.ellipse(spot.x, spot.y, 16 - (performance.now() - mark.at) / 60, 8 - (performance.now() - mark.at) / 120, 0, 0, 7); pen.stroke(); }
  }
}
