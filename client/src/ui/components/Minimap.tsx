import type { JSX } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { AerialPhoto, WorldRenderer } from "../../game/contract";
import { BUILDINGS, UNITS } from "../../generated/data";
import { Feature, Fog, Terrain, UNITS_PER_TILE } from "../../generated/interface";
import type { MatchModel } from "../../input/model";
import type { MessageKey } from "../../localization";
import { useText } from "../context";
import type { IconName } from "../icons";
import { Icon } from "./Icon";
import type { ToastTone } from "./Toast";

type Rgb = readonly [number, number, number];
const GROUND: Record<number, Rgb> = {
  [Terrain.sand]: [200, 164, 106], [Terrain.dune]: [216, 183, 122], [Terrain.grass]: [122, 148, 84], [Terrain.fertile]: [104, 138, 70], [Terrain.rock]: [140, 122, 100],
  [Terrain.cliff]: [98, 82, 66], [Terrain.shallow]: [78, 158, 172], [Terrain.water]: [52, 132, 152], [Terrain.deep]: [34, 98, 122], [Terrain.road]: [176, 148, 108],
};
const TREES: Rgb = [72, 112, 58];
/** Land nobody of ours has seen: an old chart that knows rivers and hills, and nothing that stands on them. */
const CHART: Rgb = [72, 64, 50];
const CHART_WATER: Rgb = [40, 68, 76];
const isWater = (terrain: number): boolean => terrain >= Terrain.shallow && terrain <= Terrain.deep;

/** A new canvas is 300 by 150, so one side alone does not tell whether it has its size already. */
function square(canvas: HTMLCanvasElement, side: number): void {
  if (canvas.width !== side || canvas.height !== side) canvas.width = canvas.height = side;
}

/** One pixel per tile. `paint` gives red, green, blue and how opaque it is. */
function paintTiles(size: number, canvas: HTMLCanvasElement, paint: (tile: number) => readonly [number, number, number, number?]): void {
  square(canvas, size);
  const image = new ImageData(size, size);
  for (let i = 0; i < size * size; i++) { const [r, g, b, a = 255] = paint(i); image.data[i * 4] = r; image.data[i * 4 + 1] = g; image.data[i * 4 + 2] = b; image.data[i * 4 + 3] = a; }
  canvas.getContext("2d")!.putImageData(image, 0, 0);
}

/** How much light a slope gets, 1 on flat land. The sun stands in the south-west, as in the world. */
function relief({ height, size }: MatchModel, tile: number): number {
  const x = tile % size;
  const at = (dx: number, dy: number): number => height[x + dx < 0 || x + dx >= size ? tile : tile + dx + dy * size] ?? height[tile]!;
  return Math.max(0.55, Math.min(1.5, 1 + (at(1, 0) - at(-1, 0)) * 0.07 + (at(0, -1) - at(0, 1)) * 0.05));
}

/** Draws the whole map into `context` at `pixels` wide. Shared by the HUD, the editor and save previews. */
export class MinimapPainter {
  readonly #chart = document.createElement("canvas");
  readonly #ground = document.createElement("canvas");
  /** Opaque where the land is known. */
  readonly #known = document.createElement("canvas");
  /** Shade over what is known but not in sight. */
  readonly #shade = document.createElement("canvas");
  readonly #land = document.createElement("canvas");
  #version = -1;

  constructor(private readonly model: MatchModel, private readonly colorOf: (seat: number) => string, private readonly photo: () => AerialPhoto | undefined) {}

  paint(context: CanvasRenderingContext2D, pixels: number): void {
    const { model } = this;
    const { view, size } = model;
    if (!view) return;
    if (this.#version !== model.mapVersion) { this.#paintGround(); this.#version = model.mapVersion; }
    paintTiles(size, this.#known, (i) => [0, 0, 0, view.fogAt(i) === Fog.hidden ? 0 : 255]);
    paintTiles(size, this.#shade, (i) => [14, 12, 9, view.fogAt(i) === Fog.explored ? 120 : 0]);

    square(this.#land, pixels);
    const land = this.#land.getContext("2d")!;
    const photo = this.photo();
    land.globalCompositeOperation = "source-over";
    land.imageSmoothingQuality = "high";
    land.drawImage(photo?.image ?? this.#ground, 0, 0, pixels, pixels);
    this.#buildings(land, pixels / size, photo !== undefined);
    // Scaled up from tiles, so the border of the known is soft.
    land.globalCompositeOperation = "destination-in";
    land.drawImage(this.#known, 0, 0, pixels, pixels);

    context.imageSmoothingEnabled = true;
    context.drawImage(this.#chart, 0, 0, pixels, pixels);
    context.drawImage(this.#land, 0, 0);
    context.drawImage(this.#shade, 0, 0, pixels, pixels);
    this.#units(context, pixels / size / UNITS_PER_TILE, pixels / 240);
  }

  /** The chart, and the ground for as long as there is no photo of it. */
  #paintGround(): void {
    const { model } = this;
    const lit = ([r, g, b]: Rgb, tile: number): [number, number, number] => { const light = relief(model, tile); return [r * light, g * light, b * light]; };
    paintTiles(model.size, this.#chart, (i) => lit(isWater(model.terrain[i]!) ? CHART_WATER : CHART, i));
    paintTiles(model.size, this.#ground, (i) => lit(model.feature[i] === Feature.palm || model.feature[i] === Feature.tree ? TREES : GROUND[model.terrain[i]!] ?? GROUND[Terrain.sand]!, i));
  }

  /** In a photo the roofs are there already and only need their owner's color. */
  #buildings(context: CanvasRenderingContext2D, scale: number, pictured: boolean): void {
    for (const building of this.model.buildings(() => true)) {
      const def = BUILDINGS[building.kind]!;
      const thin = def.role === "wall" || def.role === "canal" || def.role === "trench";
      if (pictured && thin && def.role !== "wall") continue;
      const [width, depth] = building.rotation % 2 ? [def.size[1], def.size[0]] : def.size;
      const least = thin ? 1.4 : 3;
      const box = [building.x * scale, building.y * scale, Math.max(least, width * scale), Math.max(least, depth * scale)] as const;
      context.fillStyle = context.strokeStyle = this.colorOf(building.owner);
      context.globalAlpha = pictured ? (thin ? 0.55 : 0.3) : 1;
      context.fillRect(...box);
      context.globalAlpha = 1;
      if (pictured && !thin) { context.lineWidth = scale * 0.4; context.strokeRect(...box); }
      if (def.role === "keep") { context.strokeStyle = "#F3E8CC"; context.lineWidth = scale * 0.5; context.strokeRect(box[0] - scale * 0.5, box[1] - scale * 0.5, box[2] + scale, box[3] + scale); }
    }
  }

  /** Enemies are triangles and friends are discs, so the difference survives any color vision. */
  #units(context: CanvasRenderingContext2D, scale: number, dot: number): void {
    const { model } = this;
    const owners = new Map<number, Path2D>();
    for (const unit of model.units((kind) => UNITS[kind]!.class !== "civilian")) {
      let path = owners.get(unit.owner);
      if (!path) owners.set(unit.owner, (path = new Path2D()));
      const [x, y] = [unit.x * scale, unit.y * scale];
      if (model.relationTo(unit.owner) === "enemy") { path.moveTo(x, y - 3.2 * dot); path.lineTo(x + 2.9 * dot, y + 2.2 * dot); path.lineTo(x - 2.9 * dot, y + 2.2 * dot); path.closePath(); } else { path.moveTo(x + 1.9 * dot, y); path.arc(x, y, 1.9 * dot, 0, Math.PI * 2); }
    }
    context.lineJoin = "round";
    context.strokeStyle = "rgb(12 10 8 / .85)";
    context.lineWidth = 1.6 * dot;
    for (const path of owners.values()) context.stroke(path);
    for (const [owner, path] of owners) { context.fillStyle = this.colorOf(owner); context.fill(path); }
  }
}

/** Something that goes on somewhere, in simulation units. */
export interface MapMark {
  readonly id: number;
  x: number;
  y: number;
  icon: IconName;
  tone: ToastTone;
  /** Needs the player now: it pulses, the map's frame lights up, and an arrow points there from the edge of the screen. */
  alarm: boolean;
  title: MessageKey;
}

interface MinimapProps {
  model: MatchModel;
  renderer: WorldRenderer;
  colorOf: (seat: number) => string;
  marks: readonly MapMark[];
  onOrder: (x: number, y: number, queue: boolean) => void;
}

/** North is always up, in every language. Left button or arrow keys move the camera, right button gives orders. */
export function Minimap({ model, renderer, colorOf, marks, onOrder }: MinimapProps): JSX.Element {
  const text = useText();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current!;
    const context = node.getContext("2d")!;
    const painter = new MinimapPainter(model, colorOf, () => renderer.aerial);
    const layer = document.createElement("canvas");
    let painted = "";
    let frame = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(draw);
      if (!model.view) return;
      const pixels = Math.round(node.clientWidth * Math.min(2, devicePixelRatio));
      if (!pixels) return;
      square(node, pixels);
      square(layer, pixels);
      const state = `${model.frame.peek()} ${renderer.aerial?.version} ${pixels}`;
      if (painted !== state) { painter.paint(layer.getContext("2d")!, pixels); painted = state; }
      context.drawImage(layer, 0, 0);
      const scale = pixels / (model.size * UNITS_PER_TILE);
      context.beginPath();
      for (const { x, y } of renderer.viewBounds()) context.lineTo(x * scale, y * scale);
      context.closePath();
      context.lineWidth = 3.5;
      context.strokeStyle = "rgb(23 21 16 / .6)";
      context.stroke();
      context.lineWidth = 1.7;
      context.strokeStyle = "#F3E8CC";
      context.stroke();
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [model, renderer, colorOf]);

  const point = (event: PointerEvent): { x: number; y: number } => {
    const box = canvas.current!.getBoundingClientRect();
    const world = model.size * UNITS_PER_TILE;
    const clamp = (value: number): number => Math.round(Math.max(0, Math.min(1, value)) * (world - 1));
    return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) };
  };
  const world = model.size * UNITS_PER_TILE;
  const step = world * 0.05;
  const keys: Record<string, [number, number]> = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] };
  return (
    <div class={`sod-minimap${marks.some((mark) => mark.alarm) ? " is-alarmed" : ""}`}>
      <canvas ref={canvas} tabIndex={0} role="application" aria-label={text.t("minimap.label")}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          const { x, y } = point(event);
          if (event.button === 2) { onOrder(x, y, event.shiftKey); return; }
          event.currentTarget.setPointerCapture(event.pointerId);
          renderer.camera.moveTo(x, y);
        }}
        onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) { const { x, y } = point(event); renderer.camera.moveTo(x, y, true); } }}
        onKeyDown={(event) => {
          const move = keys[event.key];
          if (!move) return;
          event.preventDefault();
          renderer.camera.moveTo(renderer.camera.x + move[0], renderer.camera.y + move[1]);
        }} />
      {marks.map(({ id, x, y, icon, tone, alarm }) => <span key={id} class={`sod-mark is-${tone}${alarm ? " is-alarm" : ""}`} aria-hidden="true" style={{ left: `${(x / world) * 100}%`, top: `${(y / world) * 100}%` }}><Icon name={icon} /></span>)}
    </div>
  );
}
