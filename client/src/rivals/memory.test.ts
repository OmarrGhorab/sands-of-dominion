import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { begin, NO_RULES } from "../game/edit";
import { records, View } from "../game/view";
import { PERSONALITIES } from "../generated/data";
import { Controller, Deed, EventKind, EventRecord, Mode, PlayerRecord, Reject, Saying } from "../generated/interface";
import { Simulation } from "../simulation/module";
import { configWords, defaultSetup } from "../ui/screens/skirmish";
import { feelingOf, grudgeOf, hasHistory, historyOf, memoryWords, regardOf, remember, type Memories } from "./memory";

const word = (regard: number, deed: Deed = Deed.none, falls = 0, triumphs = 0): number => (regard + 101) | (deed << 8) | (falls << 16) | (triumphs << 24);
const ruler = (key: (typeof PERSONALITIES)[number], memory: number) => ({ controller: Controller.computer, personality: PERSONALITIES.indexOf(key), memory });

describe("a memory", () => {
  it("is a feeling, a deed and who won how often", () => {
    const hate = word(-80, Deed.betrayed, 3, 12);
    expect([regardOf(hate), grudgeOf(hate), feelingOf(hate)]).toEqual([-80, 80, "hatred"]);
    expect(historyOf(hate)).toEqual({ deed: "betrayed", falls: 3, triumphs: 12 });
    expect([word(-30), word(0), word(30), word(90)].map(feelingOf)).toEqual(["grudge", "calm", "respect", "trust"]);
    expect([grudgeOf(word(40)), grudgeOf(0), regardOf(0)]).toEqual([0, 0, 0]);
  });
  it("counts as history only when something happened", () => {
    expect([0, word(0), word(-4), word(-20), word(0, Deed.spared)].map(hasHistory)).toEqual([false, false, false, true, true]);
  });
});

describe("remembering a match", () => {
  const before: Memories = { falcon: word(-20, Deed.crushed, 4, 1), merchant: word(50) };
  it("replaces what those who were there felt, and keeps the others", () => {
    expect(remember(before, [ruler("falcon", word(-60, Deed.refused, 5, 1))], 900)).toEqual({ falcon: word(-60, Deed.refused, 5, 1), merchant: word(50) });
  });
  it("never takes back a victory, even when an old save ends differently", () => {
    expect(historyOf(remember(before, [ruler("falcon", word(10, Deed.spared, 1, 2))], 900).falcon!)).toEqual({ deed: "spared", falls: 4, triumphs: 2 });
  });
  it("follows the stronger feeling when a ruler sat at the table twice", () => {
    expect(regardOf(remember({}, [ruler("falcon", word(10)), ruler("falcon", word(-70)), ruler("falcon", word(20))], 900).falcon!)).toBe(-70);
  });
  it("leaves everything alone after a match without grudges, or one left at once", () => {
    expect(remember(before, [ruler("falcon", 0)], 900)).toBe(before);
    expect(remember(before, [ruler("falcon", word(-90))], 20)).toBe(before);
    expect(remember(before, [{ controller: Controller.human, personality: 0, memory: word(5) }], 900)).toBe(before);
  });
  it("gives one word to each seat, and none to people and nomads", () => {
    const seats = [undefined, PERSONALITIES.indexOf("falcon"), PERSONALITIES.indexOf("raiders"), PERSONALITIES.indexOf("architect")];
    expect(memoryWords({ ...before, raiders: word(-50) }, seats)).toEqual([0, before.falcon, 0, 0]);
  });
});

describe("the engine", () => {
  it("takes the words up, greets by them and hands them back a little faded", async () => {
    const wasm = new WebAssembly.Module(await readFile(new URL("../../../build/sod.wasm", import.meta.url)));
    const setup = { ...defaultSetup(), seed: "7" };
    const simulation = await Simulation.create(wasm, configWords(setup, 0, { falcon: word(-80, Deed.refused, 2, 1) }));
    simulation.step(100);
    const view = new View(simulation.view(0, true));
    const falcon = [...records(view.players)].find((at) => PlayerRecord.controller(view.words, at) === Controller.computer)!;
    expect(PlayerRecord.memory(view.words, falcon)).toBe(word(-60, Deed.refused, 2, 1));
    const said = [...records(view.events)].filter((at) => EventRecord.kind(view.words, at) === EventKind.saying);
    expect(said.map((at) => [EventRecord.player(view.words, at), EventRecord.a(view.words, at), EventRecord.b(view.words, at)])).toEqual([[0, 1, Saying.greetRefused]]);
    const calm = await Simulation.create(wasm, configWords({ ...setup, mechanics: 0 }));
    calm.step(100);
    const other = new View(calm.view(0, true));
    for (const at of records(other.players)) expect(PlayerRecord.memory(other.words, at)).toBe(0);
  });

  it("gives the rulers of a map from the editor their memories when it is played", async () => {
    const wasm = new WebAssembly.Module(await readFile(new URL("../../../build/sod.wasm", import.meta.url)));
    const map = await Simulation.create(wasm, configWords({ ...defaultSetup(), seed: "7" }, Mode.edit));
    for (const words of begin(NO_RULES, { falcon: word(-80, Deed.crushed, 2, 1) })) expect(map.command(0, words)).toBe(Reject.ok);
    const view = new View(map.view(0, true));
    expect([...records(view.players)].map((at) => PlayerRecord.memory(view.words, at))).toContain(word(-60, Deed.crushed, 2, 1));
  });
});
