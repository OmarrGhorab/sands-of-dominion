import type { JSX } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { WorldRenderer } from "../../game/contract";
import { BUILDINGS, UNITS } from "../../generated/data";
import { Feature, Fog, Terrain, UNITS_PER_TILE } from "../../generated/interface";
import type { MatchModel } from "../../input/model";
import { useText } from "../context";

const GROUND: Record<number, readonly [number, number, number]> = {
  [Terrain.sand]: [200, 164, 106], [Terrain.dune]: [216, 183, 122], [Terrain.grass]: [122, 148, 84], [Terrain.fertile]: [104, 138, 70], [Terrain.rock]: [140, 122, 100],
  [Terrain.cliff]: [98, 82, 66], [Terrain.shallow]: [78, 158, 172], [Terrain.water]: [52, 132, 152], [Terrain.deep]: [34, 98, 122], [Terrain.road]: [176, 148, 108],
};
const TREES = [72, 112, 58] as const;

/** Paints the ground once per map change; the fog, which changes with every step, is a second layer. */
function paintGround(model: MatchModel, canvas: HTMLCanvasElement): void {
  const { size } = model;
  canvas.width = canvas.height = size;
  const image = new ImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const feature = model.feature[i];
    const [r, g, b] = feature === Feature.palm || feature === Feature.tree ? TREES : GROUND[model.terrain[i]!] ?? GROUND[Terrain.sand]!;
    const light = 0.92 + Math.min(0.24, model.height[i]! * 0.012);
    image.data.set([r * light, g * light, b * light, 255], i * 4);
  }
  canvas.getContext("2d")!.putImageData(image, 0, 0);
}
function paintFog(model: MatchModel, canvas: HTMLCanvasElement): void {
  const { size } = model;
  canvas.width = canvas.height = size;
  const image = new ImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const fog = model.view!.fogAt(i);
    image.data.set([23, 21, 16, fog === Fog.visible ? 0 : fog === Fog.explored ? 105 : 255], i * 4);
  }
  canvas.getContext("2d")!.putImageData(image, 0, 0);
}

/** Draws the whole map into `context` at `pixels` wide. Shared by the HUD and by save previews. */
export class MinimapPainter {
  readonly #ground = document.createElement("canvas");
  readonly #fog = document.createElement("canvas");
  #version = -1;

  constructor(private readonly model: MatchModel, private readonly colorOf: (seat: number) => string) {}

  paint(context: CanvasRenderingContext2D, pixels: number): void {
    const { model } = this;
    if (!model.view) return;
    if (this.#version !== model.mapVersion) { paintGround(model, this.#ground); this.#version = model.mapVersion; }
    paintFog(model, this.#fog);
    const scale = pixels / model.size;
    context.imageSmoothingEnabled = true;
    context.drawImage(this.#ground, 0, 0, pixels, pixels);
    for (const building of model.buildings(() => true)) {
      const def = BUILDINGS[building.kind]!;
      const [width, depth] = building.rotation % 2 ? [def.size[1], def.size[0]] : def.size;
      const least = def.role === "wall" || def.role === "canal" || def.role === "trench" ? 1.4 : 3;
      context.fillStyle = this.colorOf(building.owner);
      context.fillRect(building.x * scale, building.y * scale, Math.max(least, width * scale), Math.max(least, depth * scale));
      if (def.role === "keep") { context.strokeStyle = "#F3E8CC"; context.lineWidth = 1.5; context.strokeRect(building.x * scale - 1, building.y * scale - 1, width * scale + 2, depth * scale + 2); }
    }
    for (const unit of model.units((kind) => UNITS[kind]!.class !== "civilian")) {
      const x = (unit.x / UNITS_PER_TILE) * scale;
      const y = (unit.y / UNITS_PER_TILE) * scale;
      context.fillStyle = this.colorOf(unit.owner);
      // Enemies are triangles and friends are squares, so the difference survives any colour vision.
      if (model.relationTo(unit.owner) === "enemy") { context.beginPath(); context.moveTo(x, y - 3); context.lineTo(x + 2.8, y + 2.2); context.lineTo(x - 2.8, y + 2.2); context.fill(); } else context.fillRect(x - 1.3, y - 1.3, 2.6, 2.6);
    }
    context.drawImage(this.#fog, 0, 0, pixels, pixels);
  }
}

interface MinimapProps {
  model: MatchModel;
  renderer: WorldRenderer;
  colorOf: (seat: number) => string;
  /** Recent alarms, in simulation units, with their age from 0 to 1. */
  pings: () => readonly { x: number; y: number; age: number }[];
  onOrder: (x: number, y: number, queue: boolean) => void;
}

/** North is always up, in every language. Left button or arrow keys move the camera, right button gives orders. */
export function Minimap({ model, renderer, colorOf, pings, onOrder }: MinimapProps): JSX.Element {
  const text = useText();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current!;
    const context = node.getContext("2d")!;
    const painter = new MinimapPainter(model, colorOf);
    const layer = document.createElement("canvas");
    let painted = -1;
    let frame = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(draw);
      if (!model.view) return;
      const pixels = Math.round(node.clientWidth * Math.min(2, devicePixelRatio));
      if (!pixels) return;
      if (node.width !== pixels) { node.width = node.height = layer.width = layer.height = pixels; painted = -1; }
      if (painted !== model.frame.peek()) { painter.paint(layer.getContext("2d")!, pixels); painted = model.frame.peek(); }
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
      for (const { x, y, age } of pings()) {
        context.beginPath();
        context.arc(x * scale, y * scale, 4 + ((age * 5) % 1) * 11, 0, Math.PI * 2);
        context.strokeStyle = `rgb(229 90 70 / ${1 - age})`;
        context.lineWidth = 2.4;
        context.stroke();
      }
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
  const step = model.size * UNITS_PER_TILE * 0.05;
  const keys: Record<string, [number, number]> = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] };
  return (
    <canvas ref={canvas} class="sod-minimap" tabIndex={0} role="application" aria-label={text.t("minimap.label")}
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
  );
}
