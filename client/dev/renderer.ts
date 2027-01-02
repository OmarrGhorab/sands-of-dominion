import { ZOOM, type Overlay } from "../src/game/contract";
import type { Quality } from "../src/game/quality";
import { ALL_MECHANICS } from "../src/game/mechanics";
import { BUILDINGS } from "../src/generated/data";
import { TICKS_PER_SECOND } from "../src/generated/interface";
import { createWorldRenderer, type World } from "../src/renderer";
import { battle } from "./battle";
import { Fixture, type Scenario } from "./fixture";

/**
 * Renderer bench. Query: `scene` settlement, siege, stress, fog, parade, battle or march; the real simulation plays the last two; `renderer` webgpu or webgl2; `x`, `y` in tiles; `zoom`; `turn`;
 * `quality`; `overlay`; `weather`, `coming` the next one and `in` how many seconds, `harmless` when weather is only to look at; `season`; `mood`; `night` from 0 to 255; `select`; `place`; `colorblind`; `calm`; `bare` hides the numbers; `speed` of time.
 * Keys: arrows pan, wheel zooms, Q and E turn.
 */
const query = new URLSearchParams(location.search);
const number = (name: string, otherwise: number): number => Number(query.get(name) ?? otherwise);

const fixture = new Fixture((query.get("scene") ?? "settlement") as Scenario);
fixture.weather = number("weather", 0);
fixture.season = number("season", 0);
fixture.mood = number("mood", 72);
fixture.night = number("night", 0);
fixture.sky = [query.has("harmless") ? 0 : ALL_MECHANICS, number("coming", 0), query.has("coming") ? number("in", 30) * TICKS_PER_SECOND : 0];
const world = await createWorldRenderer(document.querySelector<HTMLElement>("#world")!, {
  ...(query.has("renderer") ? { backend: query.get("renderer") as "webgpu" | "webgl2" } : {}),
  quality: (query.get("quality") ?? "medium") as Quality,
  colorblind: query.has("colorblind"),
  reducedMotion: query.has("calm"),
  sharpness: number("sharpness", 1),
});
declare global { interface Window { world: World; fixture: Fixture } }
Object.assign(window, { world, fixture });

const source = query.get("scene") === "battle" || query.get("scene") === "march" ? await battle(query.get("scene") === "march") : fixture;
let tick = 0;
world.update(source.view(tick));
world.camera.moveTo(number("x", 63) * 1024, number("y", 61) * 1024, true);
world.camera.farthest = ZOOM.whole;
world.camera.zoomBy(number("zoom", 1) / world.camera.zoom);
world.camera.rotateBy(number("turn", 0));
world.setOverlay((query.get("overlay") ?? "none") as Overlay);
if (query.has("select")) {
  world.setSelection(new Set(fixture.units.filter((unit) => unit.owner === 0 && unit.lift === 0 && unit.y > 86 * 1024).map((unit) => unit.id)), fixture.buildings.find((b) => BUILDINGS[b.kind]!.key === "market")?.id);
  setInterval(() => { world.showOrder(66 * 1024, 95 * 1024, "move"); world.showOrder(72 * 1024, 95 * 1024, "attack"); }, 1000);
}
if (query.has("place")) {
  const kind = BUILDINGS.findIndex((def) => def.key === query.get("place"));
  world.setPlacement({ kind, rotation: 0, tiles: [{ x: 60, y: 86, allowed: true }, { x: 64, y: 86, allowed: false }] });
}
setInterval(() => { tick += 2; world.update(source.view(tick)); }, 100 / number("speed", 1));

const canvas = world.canvas;
canvas.addEventListener("wheel", (event) => { event.preventDefault(); world.camera.zoomBy(Math.exp(-event.deltaY * 0.0012), event.clientX, event.clientY); }, { passive: false });
canvas.addEventListener("click", (event) => { const hit = world.pick(event.clientX, event.clientY); world.setSelection(new Set(hit?.unit === undefined ? [] : [hit.unit]), hit?.unit === undefined ? hit?.building : undefined); });
window.addEventListener("keydown", (event) => {
  if (event.key === "q") world.camera.rotateBy(-1);
  if (event.key === "e") world.camera.rotateBy(1);
  const pan = { ArrowLeft: [-120, 0], ArrowRight: [120, 0], ArrowUp: [0, -120], ArrowDown: [0, 120] }[event.key];
  if (pan) world.camera.pan(pan[0]!, pan[1]!);
});

const panel = document.querySelector<HTMLElement>("#stats")!;
panel.hidden = query.has("bare");
let frames = 0;
const report = () => {
  const s = world.stats;
  if (s.drawCalls > 0) frames++;
  document.body.dataset["frames"] = String(frames);
  document.body.dataset["backend"] = s.backend;
  document.body.dataset["loading"] = String(world.loading);
  panel.textContent = `${s.backend}  ${s.fps.toFixed(1)} fps  ${s.frameMs.toFixed(1)} ms CPU\n${s.drawCalls} draws  ${(s.triangles / 1000).toFixed(0)}k triangles\n${s.units} units  ${s.buildings} buildings`;
  requestAnimationFrame(report);
};
report();
