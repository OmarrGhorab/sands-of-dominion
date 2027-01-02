import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { CONQUEST, REGIONS } from "../generated/conquest";
import { BUILDINGS, UNITS } from "../generated/data";
import { ConquestNews, ConquestOrder, ConquestOutcome, Reject } from "../generated/interface";
import { Simulation } from "../simulation/module";
import { War } from "./war";

const wasm = new WebAssembly.Module(await readFile(new URL("../../../build/sod.wasm", import.meta.url)));
const region = (key: string) => REGIONS.findIndex((def) => def.key === key), home = region(CONQUEST.home), next = region("tihama");
const swords = UNITS.findIndex((def) => def.key === "swordsman");

test("a battle goes from the map into a match and back", async () => {
  const war = await War.create(wasm, 11, 1, [0, 0, 0, 0, 0, 0]), before = war.view();
  expect(before).toMatchObject({ turn: 1, held: 1, outcome: ConquestOutcome.open });
  expect(before.march).toBeUndefined();
  expect(before.regions[home]!.owner).toBe(0);
  expect(war.castle(home).filter((piece) => BUILDINGS[piece.kind]!.key === "keep")).toHaveLength(1);

  expect(war.march(home, next, UNITS.map((_, kind) => (kind === swords ? 8 : 0)))).toBe(Reject.ok);
  expect(war.view().march).toMatchObject({ from: home, to: next, attacker: 0 });
  const { config, setup } = war.battle(), match = await Simulation.create(wasm, config);
  for (const words of setup) expect(match.command(0, words)).toBe(Reject.ok);
  match.step(100);
  // Nobody has won yet, so the army leaves and the castle stays what it was.
  expect(war.settle(match.castle(0), match.castle(1))).toBe(Reject.ok);
  const after = war.view();
  expect(after.march).toBeUndefined();
  expect(after.news.at(-1)).toMatchObject({ kind: ConquestNews.repelled, realm: 0, from: home, to: next });
  expect(after.regions[home]!.tired[swords]).toBeGreaterThan(3);
  expect(after.regions[next]!.standing).toBe(100);
});

test("a war is loaded as it was saved, and a damaged one is refused", async () => {
  const war = await War.create(wasm, 12, 2, [50, 0, 0, 0, 0, 0]);
  expect(war.command(ConquestOrder.endTurn)).toBe(Reject.ok);
  const save = war.save(), copy = await War.load(wasm, save);
  expect(copy.view()).toEqual(war.view());
  await expect(War.load(wasm, save.slice(0, 500))).rejects.toThrow("damaged");
  await expect(War.create(wasm, 1, 99, [0, 0, 0, 0, 0, 0])).rejects.toThrow("refused");
});
