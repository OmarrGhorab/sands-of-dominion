import { expect, test } from "vitest";
import { BUILDINGS } from "../generated/data";
import { tunnelOf } from "./tunnels";

const entrance = { kind: BUILDINGS.findIndex((def) => def.key === "tunnel"), x: 40, y: 30, stock: (128 - 9) | ((128 + 4) << 8), good: 0, work: 51 };

test("an entrance tells those who know it where it leads", () => {
  expect(tunnelOf(entrance)).toEqual({ x: 31, y: 34, ready: false, dug: 0.2 });
  expect(tunnelOf({ ...entrance, good: 1, work: 255 })).toMatchObject({ ready: true, dug: 1 });
  expect(tunnelOf({ ...entrance, stock: 0, work: 0 })).toBeUndefined();
  expect(tunnelOf({ ...entrance, kind: 0 })).toBeUndefined();
});
