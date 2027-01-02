import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { records, View } from "../game/view";
import { UNITS } from "../generated/data";
import { Controller, EventKind, SpyNews, SpyTask, UnitRecord, UNITS_PER_TILE } from "../generated/interface";
import { Playback } from "../simulation/playback";
import { Cast } from "./cast";
import { Scout, type Moment, type MomentKind } from "./moments";
import { cuts, direct, DROP, LENGTH, secondAt, spanOf, worldAt, type Cut } from "./plan";
import { scoreFor } from "./score";
import { listen } from "./sounds";

const wasm = new WebAssembly.Module(await readFile(new URL("../../../build/sod.wasm", import.meta.url)));
/** Two computer lords on a small map, the first a beginner and the second a master. */
const CONFIG = [96, 5, 0, 1, 2, 200, 0, 0, Controller.computer, 0, 0, 0, Controller.computer, 1, 1, 3];
const KINDS: readonly MomentKind[] = ["conquest", "breach", "stand", "odds", "battle", "fall", "town"];

const match = async (): Promise<Playback> => Playback.open(wasm, { start: { config: CONFIG }, commands: [], ticks: 0 });
/** Runs a match and looks at it twice a second for both players. */
async function scouted(ticks: number): Promise<{ playback: Playback; moments: Moment[][] }> {
  const playback = await match();
  const scouts = [new Scout(0), new Scout(1)];
  for (let first = true; playback.tick < ticks; first = false) {
    const view = new View(playback.sim.view(255, first));
    for (const scout of scouts) scout.watch(view);
    for (let i = 0; i < 10; i++) playback.step();
  }
  return { playback, moments: scouts.map((scout) => scout.moments()) };
}

describe("the plan of a clip", () => {
  const clockOf = (plan: readonly Cut[]): number[] => plan.flatMap(({ clock }) => clock.map(([, world]) => world));

  it.each(KINDS)("fills the whole clip and never turns time back (%s)", (kind) => {
    for (const before of [Infinity, 300, 20, 4]) {
      const plan = cuts(kind, scoreFor(kind, 1).pulse, before);
      expect(plan[0]!.from).toBe(0);
      expect(plan.at(-1)!.to).toBe(LENGTH);
      plan.slice(1).forEach((cut, i) => expect(cut.from).toBe(plan[i]!.to));
      const clock = clockOf(plan);
      expect(clock).toEqual([...clock].sort((one, two) => one - two));
      if (before > 4) expect(spanOf(plan)[0]).toBeGreaterThanOrEqual(-before - 0.01);
    }
  });
  it("cuts on the beat, and brings the moment on the beat where the music breaks loose", () => {
    for (let turn = 0; turn < 9; turn++) {
      const { pulse, from } = scoreFor("battle", turn);
      expect(from).toBeGreaterThan(0);
      const plan = cuts("battle", pulse);
      for (const { from: second } of plan.slice(1)) expect(Math.abs((second - DROP) / pulse.beat - Math.round((second - DROP) / pulse.beat))).toBeLessThan(1e-6);
      const peak = plan.find(({ role }) => role === "peak")!;
      expect(worldAt(peak, DROP)).toBeCloseTo(0);
      expect(secondAt(peak, 0)).toBeCloseTo(DROP);
      // Slower than life around the moment.
      expect(worldAt(peak, DROP + 1) - worldAt(peak, DROP)).toBeLessThan(0.5);
    }
  });
});

describe("the best moments of a match", () => {
  it("finds fights where they were, and shows a quiet match the town", async () => {
    const quiet = await scouted(1000);
    expect(quiet.moments.map(([best]) => best!.kind)).toEqual(["town", "town"]);

    const { playback, moments } = await scouted(18_000);
    const [best] = moments[1]!;
    expect(best!.kind).not.toBe("town");
    expect(best!.tick).toBeLessThanOrEqual(playback.tick);
    expect(moments[1]!.map(({ score }) => score)).toEqual(moments[1]!.map(({ score }) => score).sort((one, two) => two - one));
    for (const one of moments[1]!) for (const other of moments[1]!) if (one !== other) expect(Math.abs(one.tick - other.tick)).toBeGreaterThan(900);

    // The same seconds again, from a checkpoint, and cameras for them.
    const plan = cuts(best!.kind, scoreFor(best!.kind, 0).pulse, best!.before / 20);
    const [from, to] = spanOf(plan);
    await playback.seek(Math.max(0, best!.tick + Math.floor(from * 20)));
    const views = [new View(playback.sim.view(255, true))];
    while (playback.tick < best!.tick + to * 20) { playback.step(); playback.step(); views.push(new View(playback.sim.view(255, false))); }
    const cast = new Cast(views, best!, 1);
    expect(cast.people(0).length).toBeGreaterThan(0);
    const shots = direct(plan, best!.kind, cast, { ground: () => 0, top: () => 0 }, 0);
    for (const { role, pose } of shots) for (const share of [0, 0.5, 1]) {
      const { eye, look } = pose(share);
      for (const value of [...eye, ...look]) expect(Number.isFinite(value), role).toBe(true);
      expect(eye[1], role).toBeGreaterThan(1);
      expect(Math.hypot(look[0] - best!.x * 2, look[2] - best!.y * 2), `${role} looks at the battle`).toBeLessThan(80);
    }
    const { noises } = listen(views, best!.tick, shots);
    expect(noises.length).toBeGreaterThan(10);
    for (const { at, loudness, pan } of noises) { expect(at).toBeGreaterThanOrEqual(0); expect(at).toBeLessThanOrEqual(LENGTH + 0.2); expect(loudness).toBeLessThanOrEqual(1); expect(Math.abs(pan)).toBeLessThanOrEqual(1); }
  }, 60_000);

  it("counts a gate that a spy opens, if somebody is there to go through it", async () => {
    const { words, events, units } = new View((await match()).sim.view(255, true));
    const soldier = [...records(units)].find((at) => UnitRecord.owner(words, at) === 0 && UNITS[UnitRecord.kind(words, at)]!.class !== "civilian")!;
    const [x, y] = [UnitRecord.x(words, soldier), UnitRecord.y(words, soldier)];
    const best = (away: number, news: SpyNews): MomentKind => {
      const told = Int32Array.from([...words.subarray(0, events.start), 0, EventKind.spy | (SpyTask.gate | (1 << 8)) << 16, x + away * UNITS_PER_TILE, y, news, ...words.subarray(events.start)]);
      told[7]!++;
      const scout = new Scout(0);
      scout.watch(new View(told));
      return scout.moments()[0]!.kind;
    };
    expect(best(3, SpyNews.opened)).toBe("breach");
    expect(best(40, SpyNews.opened)).toBe("town");
    expect(best(3, SpyNews.ready)).toBe("town");
  });
});

it("cameras stay out of houses that are only built while they film", async () => {
  const playback = await match();
  await playback.seek(200);
  const views = [new View(playback.sim.view(255, true))];
  while (playback.tick < 1400) { await playback.seek(playback.tick + 20); views.push(new View(playback.sim.view(255, false))); }
  const moment = (x: number, y: number): Moment => ({ kind: "battle", tick: 800, x, y, day: 1, before: 800, kills: 0, losses: 0, mine: 0, theirs: 0, foe: undefined, score: 1 });
  const { growing } = new Cast(views, moment(48, 48), 0);
  expect(growing.length).toBeGreaterThan(0);
  const plan = cuts("battle", scoreFor("battle", 0).pulse);
  for (const { at, half } of growing) for (const [x, z] of [[20, 0], [-20, 0], [0, 20], [0, -20]] as const) {
    const cast = new Cast(views, moment((at[0] + x) / 2, (at[1] + z) / 2), 0, 0);
    for (const { role, pose } of direct(plan, "battle", cast, { ground: () => 0, top: () => 0 }, 0)) for (const share of [0, 0.35, 0.7, 1]) {
      const { eye } = pose(share);
      expect(eye[1] < 8 && Math.max(Math.abs(eye[0] - at[0]), Math.abs(eye[2] - at[1])) < half, role).toBe(false);
    }
  }
}, 30_000);

it("a recorded match can be run to any tick, forwards and back", async () => {
  const playback = await match();
  await playback.seek(3000);
  const there = playback.sim.checksum();
  await playback.seek(5000);
  await playback.seek(3000);
  expect(playback.tick).toBe(3000);
  expect(playback.sim.checksum()).toBe(there);
}, 30_000);
