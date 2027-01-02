import { expect, test } from "vitest";
import { ABI_VERSION, UnitRecord, ViewHeaderRecord } from "../generated/interface";
import { records, View } from "./view";

test("a view finds its sections and rejects a wrong length", () => {
  const words = new Int32Array(ViewHeaderRecord.words + 2 * UnitRecord.words + 1);
  words.set([ABI_VERSION, 40, 1, 4, 2, 0, 0, 0, 0, 1, 0]);
  words[ViewHeaderRecord.words + UnitRecord.words] = 77;
  words[ViewHeaderRecord.words + 2 * UnitRecord.words] = 0b10_01;
  const view = new View(words);
  expect([...records(view.units)].map((at) => UnitRecord.id(words, at))).toEqual([0, 77]);
  expect([view.fogAt(0), view.fogAt(1), view.fogAt(2)]).toEqual([1, 2, 0]);
  expect(() => new View(words.slice(1))).toThrow();
  expect(() => new View(words.slice(0, -1))).toThrow("words");
});
