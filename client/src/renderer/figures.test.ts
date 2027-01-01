import { describe, expect, test } from "vitest";
import { Anim } from "../generated/interface";
import { Actor, Beat, pace } from "./acting";
import { readFigure, type Clips } from "./figure";
import type { Track } from "./tracks";

const clips: Clips = {
  idle: { first: 0, count: 10, rate: 10 },
  walk: { first: 10, count: 24, rate: 24, stride: 1.8 },
  run: { first: 34, count: 18, rate: 24, stride: 2.7 },
  attack: { first: 52, count: 24, rate: 24, hold: true },
  die: { first: 76, count: 12, rate: 24, once: true },
};
const trackOf = (over: Partial<Track>): Track => ({ anim: Anim.idle, animTime: 0, travelled: 0, gait: 0, speed: 0, ...over }) as Track;
const inside = (row: number, clip: { first: number; count: number }) => row >= clip.first && row < clip.first + clip.count;

describe("what a figure does", () => {
  test("the legs follow the ground covered, whatever the frame rate", () => {
    const track = trackOf({ anim: Anim.walk, gait: 1, speed: 2 });
    const rows = (steps: number) => {
      const actor = new Actor();
      track.travelled = 0;
      let moment = actor.play(clips, track, 0.02, 1, 0);
      for (let i = 0; i < steps; i++) { track.travelled += 4.5 / steps; moment = actor.play(clips, track, 2.25 / steps, 1, 0); }
      return moment.from + moment.share;
    };
    // Four and a half metres are two and a half strides.
    expect(rows(50)).toBeCloseTo(10 + 12, 4);
    expect(rows(200)).toBeCloseTo(10 + 12, 4);
  });

  test("soldiers who set out on different feet fall into step", () => {
    const beat = new Beat();
    const files = [0, 0.3, 0.7, 1.1, 1.6].map((travelled, i) => ({ actor: new Actor(), track: trackOf({ anim: Anim.walk, gait: 1, speed: 1.5, travelled }), size: 1 + i * 0.01 }));
    for (const { actor, track, size } of files) actor.play(clips, track, 0, size, 0);
    files.forEach(({ track }, i) => { track.travelled += i * 0.35; });
    const spread = () => {
      const angles = files.map(({ actor }) => ((actor.moment.from - 10 + actor.moment.share) / 24) * Math.PI * 2);
      return 1 - Math.hypot(angles.reduce((a, b) => a + Math.cos(b), 0), angles.reduce((a, b) => a + Math.sin(b), 0)) / files.length;
    };
    const walk = (seconds: number) => {
      for (let t = 0; t < seconds; t += 0.05) { beat.begin(); for (const { actor, track, size } of files) { track.travelled += 1.5 * 0.05; actor.play(clips, track, 0.05, size, 0, beat); } }
    };
    walk(0.25);
    expect(spread()).toBeGreaterThan(0.2);
    walk(8);
    expect(spread()).toBeLessThan(0.02);
  });

  test("a walk that would look hurried becomes a run, and does not flicker back at the border", () => {
    expect(pace(clips, 2, 1, "walk")).toBe("walk");
    expect(pace(clips, 2.95, 1, "walk")).toBe("run");
    expect(pace(clips, 2.7, 1, "walk")).toBe("walk");
    expect(pace(clips, 2.7, 1, "run")).toBe("run");
    expect(pace(clips, 99, 1, "walk")).toBe("run");
  });

  test("a blow is finished and the weapon kept ready, then lowered", () => {
    const actor = new Actor();
    const track = trackOf({ anim: Anim.attack });
    const play = (seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 0.05) { track.animTime += 0.05; actor.play(clips, track, 0.05, 1, 0); } return actor.moment; };
    play(0.7);
    track.anim = Anim.idle; track.animTime = 0;
    expect(inside(play(0.2).to, clips.attack!)).toBe(true);
    expect(play(0.5).to).toBe(75);
    expect(inside(play(2).to, clips.idle)).toBe(true);
  });

  test("the next blow starts at its beginning", () => {
    const actor = new Actor();
    const track = trackOf({ anim: Anim.attack });
    for (let i = 0; i < 14; i++) { track.animTime += 0.05; actor.play(clips, track, 0.05, 1, 0); }
    track.anim = Anim.idle; track.animTime = 0;
    for (let i = 0; i < 10; i++) { track.animTime += 0.05; actor.play(clips, track, 0.05, 1, 0); }
    track.anim = Anim.attack; track.animTime = 0;
    actor.play(clips, track, 0.05, 1, 0);
    for (let i = 0; i < 4; i++) { track.animTime += 0.05; actor.play(clips, track, 0.05, 1, 0); }
    expect(actor.moment.to).toBeLessThan(clips.attack!.first + 8);
  });

  test("the fallen stay down", () => {
    const actor = new Actor();
    const track = trackOf({ anim: Anim.die });
    for (let i = 0; i < 60; i++) actor.play(clips, track, 0.05, 1, 0);
    expect(actor.moment).toEqual({ from: 87, to: 87, share: 0 });
  });
});

test("a figure file is read back as it was written", () => {
  const wick = { bone: 0, at: [0.1, 1.5, 0.2] };
  const header = { bones: 1, height: 1.8, clips, wick, levels: [{ vertices: [0, 3], indices: [0, 3] }], vertices: [0, 60], indices: [60, 6], poses: [68, 24] };
  const text = new TextEncoder().encode(JSON.stringify(header).padEnd(Math.ceil(JSON.stringify(header).length / 4) * 4));
  const file = new ArrayBuffer(4 + text.length + 92);
  const view = new DataView(file);
  view.setUint32(0, text.length, true);
  new Uint8Array(file).set(text, 4);
  const body = 4 + text.length;
  for (let i = 0; i < 3; i++) {
    view.setInt16(body + i * 20, 8192 * (i + 1), true);
    view.setUint16(body + i * 20 + 8, 65535, true);
    view.setUint8(body + i * 20 + 12, i);
    view.setUint8(body + i * 20 + 16, 255);
    view.setUint16(body + 60 + i * 2, 2 - i, true);
  }
  view.setUint16(body + 68, 0x3c00, true);
  const figure = readFigure(file);
  const { position, uv, bones, weights } = figure.levels[0]!.attributes as Record<string, { array: ArrayLike<number> }>;
  expect([...Array.from(position!.array)].filter((_, i) => i % 4 === 0)).toEqual([8192, 16384, 24576]);
  expect(uv!.array[0]).toBe(65535);
  expect([bones!.array[4], weights!.array[4]]).toEqual([1, 255]);
  expect([...Array.from(figure.levels[0]!.index.array)]).toEqual([2, 1, 0]);
  expect([figure.poses.image.width, figure.poses.image.height]).toEqual([3, 1]);
  expect(figure.wick).toEqual(wick);
});
