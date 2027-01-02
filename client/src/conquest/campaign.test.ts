import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { CONQUEST, REGIONS } from "../generated/conquest";
import { UNITS } from "../generated/data";
import { Reject } from "../generated/interface";
import { Simulation } from "../simulation/module";
import { Conquest, type WarStore } from "./campaign";

const wasm = new WebAssembly.Module(await readFile(new URL("../../../build/sod.wasm", import.meta.url)));
const engine = async () => wasm;
const region = (key: string) => REGIONS.findIndex((def) => def.key === key), home = region(CONQUEST.home), next = region("tihama");
const swords = UNITS.findIndex((def) => def.key === "swordsman"), eight = UNITS.map((_, kind) => (kind === swords ? 8 : 0));
const nobody = [0, 0, 0, 0, 0, 0];

class Drawer implements WarStore {
  kept: { id: string; bytes: Uint8Array } | undefined;
  async war() { return this.kept; }
  async keepWar(id: string, bytes: Uint8Array) { this.kept = { id, bytes }; }
}
/** What a host would report of the open battle after a while. */
async function fight(war: Conquest, ticks: number): Promise<[Int32Array, Int32Array]> {
  const { config, setup } = war.battle()!, match = await Simulation.create(wasm, config);
  for (const words of setup) expect(match.command(0, words)).toBe(Reject.ok);
  match.step(ticks);
  return [match.castle(0), match.castle(1)];
}

test("the war goes on where it was left, battle included", async () => {
  const drawer = new Drawer(), war = new Conquest(drawer, engine);
  await war.open();
  expect(war.view.value).toBeUndefined();
  await war.begin(1, nobody);
  expect(war.recruit(home, swords, 2)).toBe(Reject.ok);
  expect(war.recruit(next, swords, 2)).toBe(Reject.notYours);
  expect(war.march(home, next, eight)).toBe(Reject.ok);

  const again = new Conquest(drawer, engine);
  await again.open();
  expect(again.view.value).toEqual(war.view.value);
  const { stamp } = again.battle()!;
  expect(stamp).toMatchObject({ turn: 1, from: home, to: next, attack: true });
  expect(again.settle(stamp, ...(await fight(again, 100)))).toBe(Reject.ok);
  expect(again.view.value!.march).toBeUndefined();
  expect(again.battle()).toBeUndefined();
});

test("a battle from an older save changes nothing", async () => {
  const war = new Conquest(new Drawer(), engine);
  await war.begin(0, nobody);
  war.march(home, next, eight);
  const { stamp } = war.battle()!, told = await fight(war, 20);
  expect(war.callOff()).toBe(Reject.ok);
  expect(war.isOpen(stamp)).toBe(false);
  expect(war.settle(stamp, ...told)).toBe(Reject.notAvailable);
  expect(war.endTurn()).toBe(Reject.ok);
  // The same march a turn later is another battle, and so is one in another war.
  while (war.view.value!.march) war.delegate();
  if (war.march(home, next, eight) === Reject.ok) expect(war.isOpen(stamp)).toBe(false);
  await war.begin(0, nobody);
  war.march(home, next, eight);
  expect(war.isOpen(stamp)).toBe(false);
  expect(war.isOpen(war.battle()!.stamp)).toBe(true);
});

test("a war that can't be read says so and makes room for a new one", async () => {
  const drawer = new Drawer();
  drawer.kept = { id: "old", bytes: new TextEncoder().encode("{}") };
  const war = new Conquest(drawer, engine);
  await war.open();
  expect(war.lost.value).toBe(true);
  expect(war.view.value).toBeUndefined();
  await war.begin(2, nobody);
  expect(war.lost.value).toBe(false);
  expect(drawer.kept.id).not.toBe("old");
});
