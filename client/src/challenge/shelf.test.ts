import { expect, test } from "vitest";
import type { Castle } from "./castle";
import { CastleShelf } from "./shelf";

function storage(room = Infinity): Storage {
  const kept = new Map<string, string>();
  return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { if (value.length > room) throw new Error("full"); kept.set(key, value); } } as unknown as Storage;
}
const castle: Castle = { land: 0, buildings: [[1, 2, 3, 0]], men: [] };
const names = (shelf: CastleShelf): string[] => shelf.castles.peek().map(({ name }) => name);

test("castles stay on the shelf, the last one in front", () => {
  const disk = storage();
  const shelf = new CastleShelf(disk);
  expect(shelf.keep("a", "a", castle)).toBe(true);
  shelf.keep("b", "b", castle);
  shelf.keep("a", "rebuilt", castle);
  shelf.publish("b", "K7M2PQ");
  const later = new CastleShelf(disk);
  expect(names(later)).toEqual(["rebuilt", "b"]);
  expect(later.find("b")?.code).toBe("K7M2PQ");
  later.publish("b", undefined);
  expect(later.find("b")).not.toHaveProperty("code");
  later.remove("a");
  expect(names(new CastleShelf(disk))).toEqual(["b"]);
});

test("without storage, and with a damaged or a full one, castles last for the visit", () => {
  const broken = storage();
  broken.setItem("sod.castles", "{");
  for (const disk of [undefined, storage(10), broken]) {
    const shelf = new CastleShelf(disk);
    expect(names(shelf)).toEqual([]);
    expect(shelf.keep("a", "a", castle)).toBe(disk === broken);
    expect(names(shelf)).toEqual(["a"]);
  }
});

test("a castle is published as it was", () => {
  const shelf = new CastleShelf(storage());
  shelf.keep("a", "a", castle);
  shelf.publish("a", "K7M2PQ");
  shelf.keep("a", "a", { ...castle, buildings: [...castle.buildings] });
  expect(shelf.find("a")?.code).toBe("K7M2PQ");
  shelf.keep("a", "a", { ...castle, men: [[0, 1, 1, 0, 0]] });
  expect(shelf.find("a")?.code).toBeUndefined();
});
