import { Color, RenderPipeline, type DirectionalLight, type HemisphereLight, type Node, type Scene, type WebGPURenderer } from "three/webgpu";
import { pass } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js";
import { createWorldRenderer } from "../../src/renderer";
import type { Ground } from "../../src/renderer/ground";
import type { Tracks } from "../../src/renderer/tracks";
import { UNITS } from "../../src/generated/data";
import { TILE } from "../../src/renderer/scale";
import { install, LIGHTS } from "./air";
import { Ears, type Noise } from "./ears";
import { FilmRig } from "./rig";
import { SHOTS } from "./shots";

/**
 * Films the game: the same world, models and rules as in a match, seen through a lens and drawn one frame at a time.
 * `studio/trailer/shoot.mjs` turns the clock. Query: `shot`, and `plain` to leave out blur and glow.
 */
declare global { interface Window { film: { seconds: number; warm: number; loading: boolean; skip(seconds: number): void; where(): string[]; heard: readonly Noise[] }; clock: { now: number }; advance(milliseconds: number): void } }

/** What the renderer keeps to itself and a film has to change. */
interface Inside { camera: FilmRig; renderer: WebGPURenderer; scene: Scene; sun: DirectionalLight; sky: HemisphereLight; ground: Ground; tracks: Tracks; layers: { markers: { update(): void }; aerial: { due(): boolean } }; resize(): void }

const query = new URLSearchParams(location.search);
const shot = SHOTS[query.get("shot") ?? ""];
if (!shot) throw new Error(`Shots: ${Object.keys(SHOTS).join(", ")}`);

const world = await createWorldRenderer(document.querySelector<HTMLElement>("#world")!, { backend: "webgl2", quality: "high" });
const inside = world as unknown as Inside;
const light = { ...LIGHTS[shot.light], ...(shot.turn === undefined ? {} : { turn: shot.turn }) };
install(light, inside.scene);
const rig = (inside.camera = new FilmRig(world.canvas));
inside.resize();
inside.sun.color.set(light.sun);
inside.sun.intensity = light.strength;
inside.sky.color.set(light.sky);
inside.sky.groundColor.set(light.ground);
inside.sky.intensity = light.fill;
inside.scene.background = new Color("#000");

const scene = await shot.scene();
world.update(scene.view(0));
const far = inside.scene.children.find((child) => (child as { geometry?: { type: string } }).geometry?.type === "PlaneGeometry");
if (far) { far.position.set(scene.size * TILE / 2, 0, scene.size * TILE / 2); far.updateMatrix(); }
rig.setGround(inside.ground);
rig.heightAt = (x, z) => inside.ground.topAt(x, z);
rig.path = shot.path;
rig.shadowReach = shot.shadows ?? 60;
// Marks, bars and the photograph for the small map belong to the interface.
inside.layers.markers.update = () => {};
inside.layers.aerial.due = () => false;

const { renderer } = inside;
renderer.toneMappingExposure = light.exposure;
if (!query.has("plain")) {
  const pipeline = new RenderPipeline(renderer);
  const picture = pass(inside.scene, rig.lens);
  const color = picture.getTextureNode();
  const sharp = (shot.focus ? dof(color, picture.getViewZNode(), shot.focus.distance, shot.focus.range, shot.focus.blur) : color) as unknown as Node<"vec4">;
  pipeline.outputNode = sharp.add(bloom(sharp, 0.22, 0.6, 0.9));
  const draw = renderer.render.bind(renderer);
  let nested = false;
  renderer.render = ((what: Scene, lens: never) => {
    if (nested || what !== inside.scene) return draw(what, lens);
    nested = true;
    pipeline.render();
    nested = false;
  }) as typeof renderer.render;
}

/** Ten views a second, as in a match. The world runs for a while before the camera does, and at the speed of the shot. */
const pace = shot.speed ?? 1;
const warm = shot.warm ?? 0;
rig.time = -warm;
const ears = new Ears(rig.lens);
let tick = 0;
let next = 0;
const feed = (): void => {
  const now = window.clock.now / 1000;
  while (now >= next) { tick += 2; next += 0.1 / pace; const view = scene.view(tick); world.update(view); ears.listen(view, rig.time); }
};
/** Lets time pass in steps of a frame without drawing. */
const skip = (seconds: number): void => {
  const draw = renderer.render;
  renderer.render = () => {};
  for (let left = seconds; left > 1e-6; left -= 1 / 24) window.advance(Math.min(left, 1 / 24) * 1000);
  renderer.render = draw;
};
/** Where everybody is, to place the camera by. */
const where = (): string[] => {
  const groups = new Map<string, { n: number; x: number; z: number; near: number; far: number }>();
  for (const { kind, owner, x, z, gone } of inside.tracks.all.values()) {
    if (gone >= 0) continue;
    const key = `${owner} ${UNITS[kind]!.key}`;
    const group = groups.get(key) ?? { n: 0, x: 0, z: 0, near: Infinity, far: -Infinity };
    groups.set(key, { n: group.n + 1, x: group.x + x, z: group.z + z, near: Math.min(group.near, x), far: Math.max(group.far, x) });
  }
  return [...groups].map(([key, { n, x, z, near, far }]) => `${key} x${n} at ${(x / n).toFixed(0)},${(z / n).toFixed(0)} (x ${near.toFixed(0)}..${far.toFixed(0)})`);
};
window.film = { seconds: shot.seconds, warm, get loading() { return world.loading; }, skip, where, heard: ears.heard };
const turn = (): void => { feed(); requestAnimationFrame(turn); };
turn();
document.body.dataset["ready"] = "true";
