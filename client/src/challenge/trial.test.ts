import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { View } from "../game/view";
import { LORD_CASTLES } from "../generated/castles";
import { CHALLENGE, LANDS } from "../generated/data";
import { Controller, Reject, ViewHeaderRecord } from "../generated/interface";
import { Simulation } from "../simulation/module";
import type { Start, Verdict } from "../simulation/protocol";
import { readyArmy } from "./castle";
import { costOf } from "./draft";
import { keepAlone, starterCastle } from "./starter";
import { ATTACKS, inspectCastle, isDone, lasted, SIEGE_TICKS, siegeStart, Trial, type Judge } from "./trial";

const wasm = readFileSync(new URL("../../../build/sod.wasm", import.meta.url));
const held: Verdict = { refused: Reject.ok, fell: false, ticks: SIEGE_TICKS };
const settled = (): Promise<void> => new Promise((done) => setTimeout(done));

/** Workers that answer when they are told to. */
function judges(answer: (start: Start) => Promise<Verdict>): { make: () => Judge; open: () => number; asked: Start[] } {
  const asked: Start[] = [];
  let open = 0;
  return { asked, open: () => open, make: () => { open++; return { ask: (start) => { asked.push(start); return answer(start); }, close: () => { open--; } }; } };
}

test.each(LANDS.map(({ key }, land) => ({ key, land })))("the castle a builder starts from stands on $key and keeps to the rules", async ({ land }) => {
  for (const castle of [keepAlone(land), starterCastle(land)]) {
    const start = siegeStart(castle, readyArmy("hammer", 0)) as Extract<Start, { config: readonly number[] }>;
    const world = await Simulation.create(wasm, start.config);
    expect(start.setup!.map((words) => world.command(0, words)).filter((reason) => reason !== Reject.ok)).toEqual([]);
    world.step(20);
    expect(ViewHeaderRecord.winnerTeam(new View(world.view(0, true)).words, 0)).toBe(255);
  }
  expect(costOf(starterCastle(land))).toBeLessThan(CHALLENGE.castleGold / 2);
});

test("a trial lets every army attack from every side, each with one world, and closes its workers", async () => {
  const fall = ATTACKS.findIndex(({ army, side }) => army === "rain" && side === 2);
  const bench = judges(async (start) => (JSON.stringify(start) === JSON.stringify(siegeStart(LORD_CASTLES[0]!, readyArmy("rain", 2), Controller.computer)) ? { ...held, fell: true, ticks: 6000 } : held));
  const trial = new Trial(LORD_CASTLES[0]!, bench.make);
  expect(isDone(trial.verdicts.value)).toBe(false);
  for (let i = 0; i < ATTACKS.length && !isDone(trial.verdicts.value); i++) await settled();
  expect(bench.asked).toHaveLength(ATTACKS.length);
  expect(trial.verdicts.value.map((one) => one?.fell)).toEqual(ATTACKS.map((_, i) => i === fall));
  expect(lasted(trial.verdicts.value)).toBe(6000);
  expect(bench.open()).toBe(0);
  expect(trial.failed.value).toBe(false);
});

test("a trial that is stopped or fails leaves no worker behind", async () => {
  const waiting = judges(() => new Promise(() => undefined));
  const trial = new Trial(LORD_CASTLES[0]!, waiting.make);
  expect(waiting.open()).toBeGreaterThan(0);
  trial.stop();
  expect(waiting.open()).toBe(0);

  const broken = judges(() => Promise.reject(new Error("trap")));
  const failed = new Trial(LORD_CASTLES[0]!, broken.make);
  await settled();
  expect(failed.failed.value).toBe(true);
  expect(broken.open()).toBe(0);
});

test("a castle from a link is shown to the rules first", async () => {
  const bench = judges(async () => ({ ...held, refused: Reject.outsideYard }));
  expect(await inspectCastle(LORD_CASTLES[0]!, bench.make)).toBe(Reject.outsideYard);
  expect(bench.open()).toBe(0);
});
