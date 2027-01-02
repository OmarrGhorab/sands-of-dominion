import { expect, test } from "vitest";
import { LORD_CASTLES } from "../generated/castles";
import type { Castle } from "./castle";
import { pack, readLink, unpack } from "./link";

test.each(LORD_CASTLES)("the castle of $key travels in a link that fits into a message", async ({ land, buildings, men }) => {
  const packed = await pack({ land, buildings, men }, "قلعة الريح");
  expect(packed).toMatch(/^[\w-]+$/);
  expect(packed.length).toBeLessThan(1200);
  expect(await unpack(packed)).toEqual({ name: "قلعة الريح", castle: { land, buildings, men } });
  expect(await readLink(`#castle=~${packed}`)).toEqual({ name: "قلعة الريح", castle: { land, buildings, men } });
});

test("a link leads to a code, to a castle, or to nothing", async () => {
  expect(await readLink("")).toBeUndefined();
  expect(await readLink("#other")).toBeUndefined();
  expect(await readLink("#castle=k7m2pq")).toEqual({ code: "K7M2PQ" });
  for (const damaged of ["#castle=", "#castle=a b", "#castle=~", "#castle=~%%%", "#castle=~AAAA"]) expect(await readLink(damaged), damaged).toBe("broken");
});

test("a damaged castle is no castle", async () => {
  const tiny: Castle = { land: 0, buildings: [[1, 2, 3, 0]], men: [[4, 5, 6, 0, 1]] };
  expect(await unpack(await pack(tiny, ""))).toEqual({ name: "", castle: tiny });
  for (const wrong of [{ ...tiny, land: 200 }, { ...tiny, buildings: [[1, 2, 99, 0]] }, { ...tiny, men: [[4, 5, 6, 2, 1]] }, { ...tiny, men: [[4, 5, 6, 0, 9]] }]) expect(await unpack(await pack(wrong as unknown as Castle, ""))).toBeUndefined();
  const packed = await pack(tiny, "");
  expect(await unpack(packed.slice(0, -4))).toBeUndefined();
  // A few letters that would fill the memory.
  expect(await unpack(await pack({ land: 0, buildings: Array.from({ length: 20_000 }, () => [1, 1, 1, 0] as const), men: [] }, ""))).toBeUndefined();
});
