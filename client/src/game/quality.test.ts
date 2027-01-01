import { expect, test } from "vitest";
import { detailOf, LEVELS, pixelRatio, sharpnessFor } from "./quality";

test("the sharpness a player picks is the share of pixels that gets drawn", () => {
  for (const screen of [1, 1.5, 2, 3]) for (const share of [0.4, 0.75, 1]) expect(pixelRatio(sharpnessFor(share, screen), screen)).toBeCloseTo(share * Math.min(screen, 2));
});

test("no level draws more pixels than the screen shows", () => {
  for (const { sharpness } of Object.values(LEVELS)) expect(pixelRatio(sharpness, 1)).toBeLessThanOrEqual(1);
});

test("a choice of one's own is taken as it is, and automatic starts in the middle", () => {
  const own = { ...LEVELS.low, plants: 0 };
  expect(detailOf(own)).toBe(own);
  expect(detailOf("auto")).toBe(LEVELS.medium);
});
