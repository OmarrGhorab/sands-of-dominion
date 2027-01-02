import { signal } from "@preact/signals";
import type { WebGPURenderer } from "three/webgpu";
import { createWorldRenderer } from "../../src/renderer";
import type { Ground } from "../../src/renderer/ground";
import type { Rig } from "../../src/renderer/rig";
import { TILE } from "../../src/renderer/scale";
import { createHud, createServices } from "../../src/ui";
import { SCREENS, type Hand, type ScreenShot } from "./screens";

/**
 * Films the match as its player sees it: the game's own camera and interface over a world that the rules run. Everything
 * hangs on the clock that `studio/trailer/shoot.mjs --page screen` turns, also timers and the movements of the interface.
 */
interface Inside { camera: Rig; renderer: WebGPURenderer; ground: Ground }
/** Where the camera is and where it is going, which it otherwise decides itself. */
interface Steered { at: Record<string, number>; goal: Record<string, number>; place(): void }

const query = new URLSearchParams(location.search);
const shot: ScreenShot | undefined = SCREENS[query.get("shot") ?? ""];
if (!shot) throw new Error(`Shots: ${Object.keys(SCREENS).join(", ")}`);
const warm = shot.warm ?? 0;

const play = await shot.scene();
const world = await createWorldRenderer(document.querySelector<HTMLElement>("#world")!, { backend: "webgl2", quality: "high" });
const inside = world as unknown as Inside;

// Timers of the interface wait for the film's clock.
interface Alarm { at: number; every?: number; call(): void }
const alarms = new Map<number, Alarm>();
let count = 1_000_000;
const real = { clearTimeout: window.clearTimeout.bind(window), clearInterval: window.clearInterval.bind(window) };
const wait = (repeat: boolean) => (call: TimerHandler, delay = 0, ...rest: unknown[]): number => {
  alarms.set(++count, { at: window.clock.now + delay, ...(repeat && { every: Math.max(1, delay) }), call: () => (call as (...given: unknown[]) => void)(...rest) });
  return count;
};
Object.assign(window, {
  setTimeout: wait(false), setInterval: wait(true),
  clearTimeout: (id?: number) => { if (id !== undefined && !alarms.delete(id)) real.clearTimeout(id); },
  clearInterval: (id?: number) => { if (id !== undefined && !alarms.delete(id)) real.clearInterval(id); },
});
const ring = (): void => {
  for (const [id, alarm] of [...alarms]) {
    if (alarm.at > window.clock.now || !alarms.has(id)) continue;
    if (alarm.every) alarm.at = window.clock.now + alarm.every; else alarms.delete(id);
    alarm.call();
  }
};
/** Movements of the style sheets, which the browser would play while a frame is drawn. */
const moving = new Map<Animation, number>();
const animate = (): void => {
  for (const one of document.getAnimations()) {
    if (!moving.has(one)) { moving.set(one, window.clock.now); one.pause(); }
    const passed = window.clock.now - moving.get(one)!;
    const end = Number(one.effect?.getComputedTiming().endTime ?? 0);
    if (passed >= end) { one.finish(); moving.delete(one); } else one.currentTime = passed;
  }
};

const services = createServices(undefined);
services.settings.update({ language: "en", autosave: false, edgeScroll: false, hints: false, ...shot.settings } as never);
const link = play.link();
link.onView((view) => world.update(view));
const root = document.querySelector<HTMLElement>("#interface")!;
const hud = createHud(root, {
  ...services, link, renderer: world, onQuit: () => undefined,
  clock: { speed: signal(1), paused: signal(false), setSpeed: () => undefined, setPaused: () => undefined },
  ...(shot.names && { humans: (seat: number) => { const name = shot.names![seat]; return name ? { name, look: { banner: seat, title: "" } } : undefined; } }),
});

let time = -warm;
const steer = (): void => {
  const { x, z, zoom, turn = 0, tilt = 38 } = shot.camera(Math.max(0, time));
  const rig = inside.camera as unknown as Steered;
  // The shots were framed when the camera looked across the corners of the map.
  Object.assign(rig.goal, { x, z, zoom, turn: turn + 0.5, tilt });
  Object.assign(rig.at, { x, z, zoom, turn: turn + 0.5, tilt });
  rig.place();
};

const mouse = document.querySelector<SVGElement>("#hand")!;
const at = { x: innerWidth * 0.62, y: innerHeight * 0.6 };
/** The element a point belongs to, which for everything that is not interface is the world. */
const fire = (type: string, x: number, y: number, button: number): void => {
  const target = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("button, [role=tab]") ?? world.canvas;
  target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button, buttons: type === "pointerup" ? 0 : 1, pointerId: 1, pointerType: "mouse", bubbles: true, cancelable: true }));
  if (type === "pointerup" && target !== world.canvas && button === 0) target.click();
};
world.canvas.setPointerCapture = () => undefined;
let goal: { x: number; y: number; from: { x: number; y: number }; start: number; end: number } | undefined;
const hand: Hand = {
  ground: (x, y) => { const spot = inside.camera.project(x * TILE, inside.ground.topAt(x * TILE, y * TILE), y * TILE); return { x: spot.x, y: spot.y }; },
  button: (label) => {
    const found = [...root.querySelectorAll<HTMLElement>("button, [role=tab]")].find((one) => (one.getAttribute("aria-label") ?? one.textContent ?? "").trim().startsWith(label));
    if (!found) throw new Error(`No button "${label}"`);
    const box = found.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  },
  move: (to, seconds = 0.3) => { mouse.style.display = "block"; goal = { ...to, from: { ...at }, start: time, end: time + seconds }; },
  show: (visible) => { mouse.style.display = visible ? "block" : "none"; },
  press: (button = 0) => fire("pointerdown", at.x, at.y, button),
  release: (button = 0) => fire("pointerup", at.x, at.y, button),
  key: (code) => { window.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true })); window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true })); },
};
const follow = (): void => {
  if (goal) {
    const t = Math.min(1, (time - goal.start) / Math.max(0.001, goal.end - goal.start));
    const eased = t * t * (3 - 2 * t);
    at.x = goal.from.x + (goal.x - goal.from.x) * eased;
    at.y = goal.from.y + (goal.y - goal.from.y) * eased;
    fire("pointermove", at.x, at.y, 0);
    if (t >= 1) goal = undefined;
  }
  mouse.style.transform = `translate(${at.x}px, ${at.y}px)`;
};

const cues = [...(shot.cues ?? [])].sort(([a], [b]) => a - b);
let tick = 0;
let next = 0;
let last = 0;
const turn = (now: number): void => {
  requestAnimationFrame(turn);
  time += (now - last) / 1000;
  last = now;
  while (now / 1000 >= next) { tick += 2; next += 0.1 / (shot.speed?.(time) ?? 1); play.show(tick); }
  while (cues.length && cues[0]![0] <= time) cues.shift()![1]({ hand, hud, play, world });
  follow();
  steer();
  ring();
  animate();
};
const skip = (seconds: number): void => {
  const draw = inside.renderer.render;
  inside.renderer.render = () => undefined;
  for (let left = seconds; left > 1e-6; left -= 1 / 24) window.advance(Math.min(left, 1 / 24) * 1000);
  inside.renderer.render = draw;
};
window.film = { seconds: shot.seconds, warm, get loading() { return world.loading; }, skip, where: () => [], heard: [] } as unknown as typeof window.film;
turn(0);
document.body.dataset["ready"] = "true";
