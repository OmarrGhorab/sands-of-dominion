import { RenderPipeline, type Node, type Scene, type WebGPURenderer } from "three/webgpu";
import { pass, uniform } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js";
import type { Level } from "../game/quality";
import type { View } from "../game/view";
import { TICKS_PER_SECOND, ViewHeaderRecord } from "../generated/interface";
import { createWorldRenderer, type World } from "../renderer";
import { SUN } from "../renderer/atmosphere";
import { LensAir } from "./air";
import { Cast } from "./cast";
import type { Moment } from "./moments";
import { direct, worldAt, type Cut, type Shot } from "./plan";
import { LensRig, type Pose } from "./rig";

/** The longest step that what moves may take at once. */
const STRIDE = 1 / 24;
/** Blur sets in this close to the lens, and is gone at the distance from which an army is filmed. */
const CLOSE = 30;

/** The set of one clip: the match seen through a lens, at any second of the clip as long as it is later than the last. */
export class Picture {
  shots: readonly Shot[] = [];
  readonly #world: World;
  readonly #rig: LensRig;
  readonly #focus: Focus;
  readonly #views: readonly View[];
  readonly #moment: Moment;
  #next = 0;
  #shot: Shot | undefined;
  /** Seconds of the match, counted from the moment. */
  #now: number;

  private constructor(world: World, rig: LensRig, focus: Focus, views: readonly View[], moment: Moment) {
    this.#world = world;
    this.#rig = rig;
    this.#focus = focus;
    this.#views = views;
    this.#moment = moment;
    this.#now = this.#timeOf(views[0]!);
  }

  /** `backend` as for the match that was just played, which has found out what works here. */
  static async open(views: readonly View[], moment: Moment, player: number, cuts: readonly Cut[], { width, height, quality, backend }: { width: number; height: number; quality: Level; backend: "webgpu" | "webgl2" }, signal?: AbortSignal): Promise<Picture> {
    const host = document.createElement("div");
    let rig!: LensRig;
    const focus: Focus = { distance: uniform(20), range: uniform(20), blur: uniform(0), open: () => undefined };
    const world = await createWorldRenderer(host, {
      backend, quality,
      film: { width, height, camera: (canvas) => (rig = new LensRig(canvas)), air: (size) => new LensAir(size), develop: (renderer, scene) => develop(renderer, scene, rig, focus) },
    });
    const picture = new Picture(world, rig, focus, views, moment);
    picture.#feed(picture.#now);
    rig.heightAt = (x, z) => world.landAt(x, z);
    const cast = new Cast(views, moment, player);
    // Only a model that has arrived tells how much of the view it takes, and it only comes when somebody asks for it.
    const [x, z] = cast.spot;
    rig.pose = { eye: [x + 60, 30, z + 60], look: [x, 0, z], fov: 44 };
    for (const { at } of cast.everything) world.topAt(...at);
    for (world.play(0); world.loading; world.play(0)) {
      if (signal?.aborted) { world.dispose(); signal.throwIfAborted(); }
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    picture.shots = direct(cuts, moment.kind, cast, { ground: (gx, gz) => world.landAt(gx, gz), top: (tx, tz) => world.topAt(tx, tz) }, (Math.atan2(SUN.z, SUN.x) * 180) / Math.PI);
    return picture;
  }

  get canvas(): HTMLCanvasElement { return this.#world.canvas; }
  get rig(): LensRig { return this.#rig; }
  /** Models that are still on their way. They are only asked for once something is drawn. */
  get loading(): boolean { return this.#world.loading; }

  /** Draws the picture at a second of the clip, and returns the second of the match that it shows. */
  show(second: number): number {
    const shot = this.shots.find(({ to }) => second < to) ?? this.shots.at(-1)!;
    const now = worldAt(shot, second);
    const cut = shot !== this.#shot;
    this.#shot = shot;
    if (cut) this.#focus.open(1);
    this.#aim(shot, second);
    const last = this.#now;
    while (now - this.#now > STRIDE + 1e-6) this.#pass(this.#now + STRIDE, false);
    // A picture that shows no later a time than the last one, as at the first of a cut, is still a picture.
    this.#pass(Math.max(now, this.#now), true);
    if (cut) {
      // Whoever holds the camera sets the light once for a cut, by what is in front of it.
      this.#focus.open(Math.min(APERTURE[1], Math.max(APERTURE[0], (BRIGHT * (1 - DARK * this.#night) / Math.max(0.05, brightness(this.canvas))) ** 1.25)));
      this.#world.play(0);
    }
    return last <= now ? now : last;
  }

  dispose(): void { this.#world.dispose(); }

  #pass(to: number, seen: boolean): void {
    this.#feed(to);
    this.#world.play(to - this.#now, seen);
    this.#now = to;
  }
  #feed(until: number): void {
    for (let view = this.#views[this.#next]; view && this.#timeOf(view) <= until + 1e-6; view = this.#views[++this.#next]) this.#world.update(view);
  }
  /** From 0 by day to 1 in the middle of the night. */
  get #night(): number { return ViewHeaderRecord.night(this.#views[Math.max(0, this.#next - 1)]!.words, 0) / 255; }
  #timeOf(view: View): number { return (view.tick - this.#moment.tick) / TICKS_PER_SECOND; }

  #aim(shot: Shot, second: number): void {
    const share = (second - shot.from) / (shot.to - shot.from);
    const { eye, look, fov } = shot.pose(share);
    const rest = ([x, y, z]: Pose["eye"]): Pose["eye"] => [x, y - this.#rig.heightAt(x, z), z];
    Object.assign(this.#rig, { pose: { eye: rest(eye), look: rest(look), fov }, shake: shot.shake, shadowReach: shot.shadows, time: second });
    const distance = Math.hypot(eye[0] - look[0], eye[1] - look[1], eye[2] - look[2]);
    this.#focus.distance.value = distance;
    this.#focus.range.value = distance * 0.9;
    this.#focus.blur.value = Math.max(0, 1 - distance / CLOSE) * 2.2;
  }
}

interface Focus { distance: { value: number }; range: { value: number }; blur: { value: number }; /** How much light the lens lets in. */ open(exposure: number): void }

/** Average brightness of a good picture, and how far the lens may open or close for it. */
const BRIGHT = 0.4;
/** How much darker a good picture of the night is. */
const DARK = 0.5;
const APERTURE = [0.9, 1.9] as const;
const METER = 24;
const meter = new OffscreenCanvas(METER, METER).getContext("2d", { willReadFrequently: true })!;

/** Brightness of a picture from 0 to 1. The sky, in the upper third, doesn't count: it would leave everybody below it in the dark. */
function brightness(canvas: HTMLCanvasElement): number {
  meter.drawImage(canvas, 0, canvas.height / 3, canvas.width, (canvas.height * 2) / 3, 0, 0, METER, METER);
  const { data } = meter.getImageData(0, 0, METER, METER);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11;
  return sum / (METER * METER * 255);
}

/** What a lens adds to the picture: whatever is near or far gets soft in a close shot, and bright things glow. */
function develop(renderer: WebGPURenderer, scene: Scene, rig: LensRig, focus: Focus): () => void {
  const { distance, range, blur } = focus;
  const plain = renderer.toneMappingExposure;
  focus.open = (exposure) => { renderer.toneMappingExposure = plain * exposure; };
  const pipeline = new RenderPipeline(renderer);
  const picture = pass(scene, rig.lens);
  const sharp = dof(picture.getTextureNode(), picture.getViewZNode(), distance as never, range as never, blur as never) as unknown as Node<"vec4">;
  pipeline.outputNode = sharp.add(bloom(sharp, 0.2, 0.6, 0.9));
  return () => pipeline.render();
}
