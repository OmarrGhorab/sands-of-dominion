import { describe, expect, it, vi } from "vitest";
import type { GameLink, WorldRenderer } from "../game/contract";
import { BUILDINGS } from "../generated/data";
import { Command, Reject, UNITS_PER_TILE } from "../generated/interface";
import { ACTIONS, actionFor, chordLabel, chordOf, defaultBindings, rebind, restoreBindings } from "./bindings";
import { commands, Orders } from "./orders";
import { cornerFor, lineTiles, PlacementController } from "./placement";

const press = (code: string, modifiers: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey" | "altKey", boolean>> = {}) => ({ code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...modifiers });

describe("bindings", () => {
  it.each(["explorer", "commander"] as const)("gives every action a key and no key two actions in the %s preset", (preset) => {
    const bindings = defaultBindings(preset);
    const keys = ACTIONS.flatMap((action) => bindings[action]);
    expect(ACTIONS.filter((action) => !bindings[action].length)).toEqual([]);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("prefers an exact chord and otherwise ignores Shift, which queues orders", () => {
    const bindings = defaultBindings("explorer");
    expect(actionFor(bindings, press("F3"))).toBe("diplomacy");
    expect(actionFor(bindings, press("F3", { shiftKey: true }))).toBe("performance");
    expect(actionFor(bindings, press("KeyF", { shiftKey: true }))).toBe("attackMove");
    expect(actionFor(bindings, press("KeyA", { metaKey: true }))).toBe("selectArmy");
    expect(actionFor(bindings, press("KeyA", { altKey: true }))).toBeUndefined();
  });
  it("does not treat a lone modifier as a key", () => expect(chordOf(press("ShiftLeft", { shiftKey: true }))).toBeUndefined());
  it("moves a taken key and reports who lost it", () => {
    const { bindings, displaced } = rebind(defaultBindings("explorer"), "stop", "KeyF");
    expect(displaced).toBe("attackMove");
    expect(bindings.stop).toEqual(["KeyF"]);
    expect(bindings.attackMove).toEqual([]);
  });
  it("lets a new action take its keys from bindings saved before it existed", () => {
    const { inventory: _, ...older } = { ...defaultBindings("explorer"), cycleSelection: ["Tab"], stop: ["KeyJ"], patrol: [] };
    const bindings = restoreBindings(older, "explorer");
    expect(actionFor(bindings, press("Tab"))).toBe("inventory");
    expect(bindings.cycleSelection).toEqual(["KeyC"]);
    expect([bindings.stop, bindings.patrol]).toEqual([["KeyJ"], []]);
  });
  it("labels chords as the keyboard does", () => expect(["Ctrl+KeyA", "ArrowUp", "Shift+F3", undefined].map(chordLabel)).toEqual(["Ctrl+A", "↑", "Shift+F3", "–"]));
});

describe("commands", () => {
  it("writes the id count before the ids", () => expect(commands.move([7, 9], 10, 20, 2, 1)).toEqual([Command.move, 10, 20, 2, 1, 2, 7, 9]));
  it("packs line corners", () => expect(commands.buildLine(1, 3, 4, 5, 6)).toEqual([Command.buildLine, 1, 3 | (4 << 16), 5 | (6 << 16), 0, 0]));
});

describe("wall lines", () => {
  it("connects any two tiles by single steps", () => {
    for (const end of [{ x: 9, y: 2 }, { x: -3, y: 7 }, { x: 0, y: -5 }, { x: 4, y: 4 }, { x: 0, y: 0 }]) {
      const tiles = lineTiles({ x: 0, y: 0 }, end);
      expect(tiles).toHaveLength(Math.abs(end.x) + Math.abs(end.y) + 1);
      expect(tiles.at(-1)).toEqual(end);
      tiles.slice(1).forEach((tile, i) => expect(Math.abs(tile.x - tiles[i]!.x) + Math.abs(tile.y - tiles[i]!.y)).toBe(1));
    }
  });
  it("centers a turned building on the pointer", () => {
    const point = { x: 10 * UNITS_PER_TILE, y: 10 * UNITS_PER_TILE };
    expect(cornerFor([4, 2], 0, point)).toEqual({ x: 8, y: 9 });
    expect(cornerFor([4, 2], 1, point)).toEqual({ x: 9, y: 8 });
  });
});

describe("placement", () => {
  const at = (x: number, y: number) => ({ x: x * UNITS_PER_TILE, y: y * UNITS_PER_TILE });
  const kind = (key: string): number => BUILDINGS.findIndex((def) => def.key === key);
  function setup(answer: number = Reject.ok) {
    const send = vi.fn(async (_: readonly number[]) => answer);
    const setPlacement = vi.fn<WorldRenderer["setPlacement"]>();
    const refused = vi.fn();
    const link = { send, checkBuild: async (_: number, x: number) => (x < 0 ? Reject.offMap : Reject.ok) } as unknown as GameLink;
    return { send, refused, setPlacement, placement: new PlacementController(link, { setPlacement } as unknown as WorldRenderer, new Orders(link, refused)) };
  }
  it("builds once and lets go of the ghost", async () => {
    const { placement, send } = setup();
    placement.begin(kind("warehouse"));
    placement.press(at(10, 10));
    await placement.release(false);
    expect(send).toHaveBeenCalledExactlyOnceWith(commands.build(kind("warehouse"), 9, 9, 0));
    expect(placement.active).toBe(false);
  });
  it("keeps a refused building on the pointer and says why", async () => {
    const { placement, refused } = setup(Reject.occupied);
    placement.begin(kind("warehouse"));
    placement.press(at(10, 10));
    await placement.release(false);
    expect(refused).toHaveBeenCalledWith(Reject.occupied);
    expect(placement.active).toBe(true);
  });
  it("drags walls as a line and shows which tiles the engine refuses", async () => {
    const { placement, send, setPlacement } = setup();
    placement.begin(kind("sandstone_wall"));
    placement.press(at(2.5, 5.5));
    placement.hover(at(-0.5, 5.5));
    await vi.waitFor(() => expect(setPlacement.mock.lastCall![0]!.tiles.map((tile) => tile.allowed)).toEqual([true, true, true, false]));
    expect(placement.state.value).toMatchObject({ count: 4, allowed: 3, reason: Reject.offMap });
    placement.hover(at(4.5, 5.5));
    await placement.release(false);
    expect(send).toHaveBeenCalledExactlyOnceWith(commands.buildLine(kind("sandstone_wall"), 2, 5, 4, 5));
    expect(placement.active).toBe(true);
  });
  it("waits for confirmation after a touch", async () => {
    const { placement, send } = setup();
    placement.begin(kind("warehouse"));
    placement.press(at(10, 10));
    await placement.release(false, true);
    expect(send).not.toHaveBeenCalled();
    await placement.confirm(false);
    expect(send).toHaveBeenCalledOnce();
  });
});
