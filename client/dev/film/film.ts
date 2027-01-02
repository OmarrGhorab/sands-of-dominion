import { Color, RenderPipeline, type DirectionalLight, type HemisphereLight, type Node, type Scene, type WebGPURenderer } from "three/webgpu";
import { pass, uniform } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js";
import { createWorldRenderer } from "../../src/renderer";
import type { Ambience } from "../../src/renderer/ambience";
import { instance } from "../../src/renderer/batch";
import type { Buildings } from "../../src/renderer/buildings";
import { Sheet, type Particles, type Puff } from "../../src/renderer/effects";
import type { Ground } from "../../src/renderer/ground";
import { Batches, type Stage } from "../../src/renderer/stage";
import type { Tracks } from "../../src/renderer/tracks";
import { UNITS } from "../../src/generated/data";
import { TILE } from "../../src/renderer/scale";
import { install, shine } from "./air";
import { Ears, type Noise } from "./ears";
import { Glow } from "./glow";
import { FilmRig } from "./rig";
import { SHOTS, type Dresser, type Shot } from "./shots";

/**
 * Films the game: the same world, models and rules as in a match, seen through a lens and drawn one frame at a time.
 * `studio/trailer/shoot.mjs` turns the clock. Query: `shot`, and `plain` to leave out blur and glow.
 */
declare global { interface Window { film: { seconds: number; warm: number; loading: boolean; rig: FilmRig; skip(seconds: number): void; where(): string[]; heard: readonly Noise[] }; clock: { now: number }; advance(milliseconds: number): void } }

/** What the renderer keeps to itself and a film has to change. */
interface Inside {
  camera: FilmRig; renderer: WebGPURenderer; scene: Scene; sun: DirectionalLight; sky: HemisphereLight; ground: Ground; tracks: Tracks;
  layers: { stage: Stage; particles: Particles; buildings: Buildings; ambience: Ambience; markers: { update(): void }; aerial: { due(): boolean } };
  resize(): void;
}

const WHITE = new Color("#FFF");
const query = new URLSearchParams(location.search);
const shot: Shot | undefined = SHOTS[query.get("shot") ?? ""];
if (!shot) throw new Error(`Shots: ${Object.keys(SHOTS).join(", ")}`);

const world = await createWorldRenderer(document.querySelector<HTMLElement>("#world")!, { backend: "webgl2", quality: "high" });
const inside = world as unknown as Inside;
const { renderer } = inside;
const warm = shot.warm ?? 0;
const light = (seconds: number) => (typeof shot.light === "function" ? shot.light(seconds) : shot.light);
shine(light(0), inside.sun, inside.sky);
install(inside.scene);
const rig = (inside.camera = new FilmRig(world.canvas));
inside.resize();
inside.scene.background = new Color("#000");

const scene = await shot.scene();
world.update(scene.view(0));
const { layers } = inside;
const far = inside.scene.children.find((child) => (child as { geometry?: { type: string } }).geometry?.type === "PlaneGeometry");
if (far) { far.position.set(scene.size * TILE / 2, 0, scene.size * TILE / 2); far.updateMatrix(); }
rig.setGround(inside.ground);
rig.heightAt = (x, z) => inside.ground.topAt(x, z);
rig.path = shot.path;
rig.shake = shot.shake ?? 0;
rig.shadowReach = shot.shadows ?? 60;
rig.time = -warm;
// Marks, bars and the photograph for the small map belong to the interface.
layers.markers.update = () => {};
layers.aerial.due = () => false;

// Smoke and dust take the brightness of the day and some of its color.
const tint = new Color();
const emit = layers.particles.emit.bind(layers.particles);
layers.particles.emit = (puff: Puff) => {
  const { sun, smoke } = light(Math.max(0, rig.time));
  tint.set(puff.sheet === Sheet.fire ? "#FFF" : sun).lerp(WHITE, 0.35).multiplyScalar(puff.sheet === Sheet.fire ? 1 : smoke * 1.15);
  emit({ ...puff, color: [puff.color[0] * tint.r, puff.color[1] * tint.g, puff.color[2] * tint.b] });
};
const glow = new Glow(inside.scene, shot.lamps ?? 0, layers.stage.flames);
const props = new Batches(layers.stage, layers.stage.stillSurface);
const dresser: Dresser = {
  flame: (x, z, size, height = 0) => layers.stage.flames.push(x, rig.heightAt(x, z) + height, z, [0, 0, 0], size, (x * 7.3 + z * 3.1) % 1),
  light: (x, z, height, power) => glow.add(x, rig.heightAt(x, z) + height, z, power, 0.3),
  prop: (key, x, z, yaw = 0, scale = 1) => props.get(key).push(instance({ x, y: rig.heightAt(x, z), z, yaw, sx: scale, sy: scale, sz: scale, seed: (x * 3.7 + z) % 1 })),
  puff: (puff) => layers.particles.emit(puff),
  height: (x, z) => rig.heightAt(x, z),
  random: () => Math.random(),
};
// The renderer draws fires and animals between clearing its flames and sending them off, and so does the set.
const ambience = layers.ambience.update.bind(layers.ambience);
layers.ambience.update = (seconds: number) => {
  ambience(seconds);
  props.begin();
  shot.dress?.(dresser, rig.time, seconds);
  props.end();
  for (const site of layers.buildings.sites.values()) if (site.fire > 0) glow.add(site.cx, site.cy + 3, site.cz, (site.fire / 255) * 130, (site.id * 0.37) % 1);
  glow.update(rig.time + warm, rig.center);
  shine(light(Math.max(0, rig.time)), inside.sun, inside.sky);
  renderer.toneMappingExposure = light(Math.max(0, rig.time)).exposure;
};

const focus = [uniform(20), uniform(20), uniform(1)] as const;
if (!query.has("plain")) {
  const pipeline = new RenderPipeline(renderer);
  const picture = pass(inside.scene, rig.lens);
  const color = picture.getTextureNode();
  const sharp = (shot.focus ? dof(color, picture.getViewZNode(), ...focus) : color) as unknown as Node<"vec4">;
  pipeline.outputNode = sharp.add(bloom(sharp, 0.22, 0.6, 0.9));
  const draw = renderer.render.bind(renderer);
  let nested = false;
  renderer.render = ((what: Scene, lens: never) => {
    if (nested || what !== inside.scene) return draw(what, lens);
    const at = typeof shot.focus === "function" ? shot.focus(Math.max(0, rig.time)) : shot.focus;
    if (at) [at.distance, at.range, at.blur].forEach((value, i) => { focus[i]!.value = value; });
    nested = true;
    pipeline.render();
    nested = false;
  }) as typeof renderer.render;
}

/** Ten views a second, as in a match. The world runs for a while before the camera does, and at the speed of the shot. */
const pace = shot.speed ?? 1;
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
    groups.set(key, { n: group.n + 1, x: group.x + x, z: group.z + z, near: Math.min(group.near, z), far: Math.max(group.far, z) });
  }
  return [...groups].map(([key, { n, x, z, near, far }]) => `${key} x${n} at ${(x / n).toFixed(0)},${(z / n).toFixed(0)} (z ${near.toFixed(0)}..${far.toFixed(0)})`);
};
window.film = { seconds: shot.seconds, warm, rig, get loading() { return world.loading; }, skip, where, heard: ears.heard };
const turn = (): void => { feed(); requestAnimationFrame(turn); };
turn();
document.body.dataset["ready"] = "true";
