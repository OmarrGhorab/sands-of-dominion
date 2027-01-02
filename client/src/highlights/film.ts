import { AudioBufferSource, BufferTarget, canEncodeAudio, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output } from "mediabunny";
import type { Level } from "../game/quality";
import type { View } from "../game/view";
import { mix, type Sounds } from "./mix";
import type { Moment } from "./moments";
import { Picture } from "./picture";
import { DROP, LENGTH, type Cut } from "./plan";
import type { Score } from "./score";
import { listen } from "./sounds";
import { Titles, type Words } from "./titles";

/** Every app and phone plays the first. The others are for browsers that can't make it. */
const PICTURE = ["avc", "hevc", "vp9", "av1"] as const;
const SOUND = ["aac", "opus"] as const;
/** Bits a second for each pixel of a 30th of a second: enough for dust and sand, which are hard to squeeze. */
const DENSITY = 0.19;

export interface Scene { views: readonly View[]; moment: Moment; player: number; cuts: readonly Cut[]; score: Score; words: Words; line?: string }
export interface Shape {
  /** Pixels across. The clip is 16 to 9, upright. */
  width: number;
  /** Pictures a second. */
  rate: number;
  quality: Level;
  backend: "webgpu" | "webgl2";
}

/** Whether this browser can put together a clip at all. */
export async function canFilm({ width, rate }: Shape): Promise<boolean> {
  return typeof VideoEncoder !== "undefined" && typeof OfflineAudioContext !== "undefined" && (await codec(width, rate)) !== null;
}
const heightOf = (width: number): number => (width * 16) / 9;
const bitsOf = (width: number, rate: number): number => Math.round(width * heightOf(width) * rate * DENSITY);
const codec = (width: number, rate: number) => getFirstEncodableVideoCodec([...PICTURE], { width, height: heightOf(width), bitrate: bitsOf(width, rate) });

/** Films a moment and returns the clip as an MP4. `onto` shows every picture as it is made; `done` counts from 0 to 1. */
export async function film(scene: Scene, { width, rate, quality, backend }: Shape, onto: HTMLCanvasElement, done: (share: number) => void, signal: AbortSignal): Promise<Blob> {
  const { views, moment, player, cuts, score, words, line } = scene;
  const height = heightOf(width);
  const picked = await codec(width, rate);
  if (!picked) throw new Error("This browser can't make videos");
  const picture = await Picture.open(views, moment, player, cuts, { width, height, quality, backend }, signal);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  try {
    Object.assign(onto, { width, height });
    const to = onto.getContext("2d", { alpha: false });
    if (!to) throw new Error("There is no canvas to draw on");
    const at = (role: Cut["role"]): number => cuts.find((cut) => cut.role === role)!.from;
    const titles = await Titles.open(to, words, { opening: cuts[0]!.to, drop: moment.kind === "town" ? Infinity : DROP, after: at("after"), end: at("end"), length: LENGTH });

    const images = new CanvasSource(onto, { codec: picked, bitrate: bitsOf(width, rate), keyFrameInterval: 1 });
    output.addVideoTrack(images, { frameRate: rate });
    const voices = (await Promise.all(SOUND.map(async (one) => ((await canEncodeAudio(one, { numberOfChannels: 2, sampleRate: 48_000, bitrate: 192_000 })) ? one : undefined)))).find((one) => one !== undefined);
    const sound = voices && new AudioBufferSource({ codec: voices, bitrate: 192_000 });
    if (sound) output.addAudioTrack(sound);
    await output.start();
    if (sound) {
      const parts: Sounds = { score, ...listen(views, moment.tick, picture.shots), cuts: cuts.map(({ from }) => from), ...(line ? { line } : {}) };
      await sound.add(await mix(parts));
      sound.close();
    }

    // The first pictures only ask for the models, which are not there yet.
    for (picture.show(0); picture.loading; picture.show(0)) { signal.throwIfAborted(); await pause(30); }
    const frames = LENGTH * rate;
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      picture.show(i / rate);
      to.drawImage(picture.canvas, 0, 0, width, height);
      titles.draw(i / rate);
      // Waits whenever the encoder falls behind.
      await images.add(i / rate, 1 / rate);
      done((i + 1) / frames);
      await breathe();
    }
    images.close();
    await output.finalize();
    return new Blob([output.target.buffer!], { type: "video/mp4" });
  } catch (error) {
    if (output.state === "started") await output.cancel().catch(() => undefined);
    throw error;
  } finally {
    picture.dispose();
  }
}

const pause = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));
/** Lets the page answer a click between two pictures. Unlike a timer this is not slowed down in a tab nobody looks at. */
const channel = new MessageChannel();
function breathe(): Promise<void> {
  return new Promise((resolve) => { channel.port1.onmessage = () => resolve(); channel.port2.postMessage(0); });
}
