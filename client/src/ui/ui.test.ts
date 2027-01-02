import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Controller, Mechanic } from "../generated/interface";
import { TIERS } from "../generated/progression";
import { ORDER_PICTURES } from "./components/Art";
import { placeNear } from "./components/overlay";
import { rove } from "./components/roving";
import { ICONS, PICTURES } from "./icons";
import { configWords, defaultSetup, seedWords } from "./screens/skirmish";
import { SettingsStore } from "./settings";

function memory(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) } as unknown as Storage;
}

describe("settings", () => {
  it("survive a restart", () => {
    const storage = memory();
    new SettingsStore(storage).update({ language: "ar", textScale: 1.3 });
    expect(new SettingsStore(storage).value).toMatchObject({ language: "ar", textScale: 1.3 });
  });
  it("fill in what an older or damaged entry lacks", () => {
    expect(new SettingsStore(memory({ "sod.settings": '{"volumes":{"music":0}}' })).value.volumes).toMatchObject({ music: 0, master: 0.8 });
    expect(new SettingsStore(memory({ "sod.settings": "{oops" })).value.preset).toBe("explorer");
  });

  it("saves only what the player changed, so that a new default reaches everybody else", () => {
    const storage = memory();
    new SettingsStore(storage).update({ edgeScroll: false });
    expect(JSON.parse(storage.getItem("sod.settings")!)).toEqual({ edgeScroll: false });
  });
});
describe("pictures", () => {
  const files = (folder: string): string[] => readdirSync(new URL(`../../public/${folder}`, import.meta.url)).map((file) => `${folder}/${file.replace(".webp", "")}`).sort();
  const shown = [...new Set(Object.values(PICTURES))];
  it("of orders are all there, and none is left over", () => {
    expect(files("orders")).toEqual(ORDER_PICTURES.map((name) => `orders/${name}`).sort());
  });
  it("of buildings, goods and the menu are all there, and none is left over", () => {
    for (const folder of ["buildings", "goods"]) expect(files(folder)).toEqual(shown.filter((path) => path.startsWith(`${folder}/`)).sort());
    expect(files("menu")).toEqual([...shown.filter((path) => path.startsWith("menu/")), "menu/view"].sort());
    for (const folder of ["orders", "units"]) expect(files(folder)).toEqual(expect.arrayContaining(shown.filter((path) => path.startsWith(`${folder}/`))));
  });
  it("of medals are all there, and none is left over", () => {
    expect(files("medals")).toEqual(TIERS.flatMap(({ key, divisions }) => (divisions > 1 ? Array.from({ length: divisions }, (_, i) => `medals/${key}-${i + 1}`) : [`medals/${key}`])).sort());
  });
  it("never share a name with a sign", () => {
    expect(Object.keys(PICTURES).filter((name) => name in ICONS)).toEqual([]);
  });
});
describe("world setup", () => {
  it("keeps numeric seeds and hashes words, always in 32-bit halves", () => {
    expect(seedWords(" 42 ")).toEqual([42, 0]);
    expect(seedWords("4294967297")).toEqual([1, 1]);
    expect(seedWords("oasis")).not.toEqual(seedWords("Oasis"));
    for (const word of seedWords("واحة")) expect(word | 0).toBe(word);
  });
  it("writes the config words the engine expects", () => {
    const setup = { ...defaultSetup(), seed: "7", fog: false, mechanics: 0, team: 2, opponents: [{ personality: 3, difficulty: 5, team: 1 }] };
    const words = [128, 7, 0, 1, 2, 100, 1, 0, Controller.human, 2, 0, 2, Controller.computer, 1, 3, 5];
    expect(configWords(setup)).toEqual(words);
    // What the rulers remember follows the players.
    expect(configWords({ ...setup, mechanics: Mechanic.grudges }, 0, { scorpion: 77 })).toEqual([...words.with(7, Mechanic.grudges), 0, 77]);
  });
});
describe("keyboard and placement helpers", () => {
  it("follow the reading direction", () => {
    expect([rove("ArrowRight", 2, 3, false), rove("ArrowRight", 2, 3, true), rove("ArrowDown", 0, 3, false, true), rove("x", 0, 3, false)]).toEqual([0, 1, 1, undefined]);
  });
  it("keep tooltips on screen", () => {
    const screen = { width: 800, height: 600 };
    expect(placeNear({ left: 0, top: 0, right: 20, bottom: 20 }, { width: 200, height: 100 }, screen, "top", false)).toEqual({ left: 8, top: 28 });
    expect(placeNear({ left: 780, top: 580, right: 800, bottom: 600 }, { width: 200, height: 100 }, screen, "top", false)).toEqual({ left: 592, top: 472 });
  });
});
