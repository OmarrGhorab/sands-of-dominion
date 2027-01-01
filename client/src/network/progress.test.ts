import { expect, it } from "vitest";
import { BANNERS, LEVELS, TIERS } from "../generated/progression";
import { isOpen, levelOf, rankOf } from "./progress";

it("counts levels as the server does", () => {
  const second = LEVELS.first;
  const third = second + LEVELS.first + LEVELS.step;
  expect([0, second - 1, second, third - 1, third].map((experience) => levelOf(experience).level)).toEqual([1, 1, 2, 2, 3]);
  expect(levelOf(second + 7)).toEqual({ level: 2, into: 7, needed: LEVELS.first + LEVELS.step });
  expect(levelOf(1e9)).toMatchObject({ level: LEVELS.top, needed: 0 });
});

it("names a rank for every rating", () => {
  expect([0, 1200, 1250, 1349, 1350, 1500, 1799].map((rating) => { const { tier, division } = rankOf(rating); return `${tier} ${division}`; }))
    .toEqual(["bronze 3", "bronze 3", "bronze 2", "bronze 1", "silver 3", "gold 3", "emerald 1"]);
  expect([1800, 1999, 2000, 3000].map((rating) => rankOf(rating).tier)).toEqual(["emir", "emir", "sultan", "sultan"]);
  const orders = Array.from({ length: 100 }, (_, i) => rankOf(1100 + i * 10).order);
  expect(orders).toEqual([...orders].sort((a, b) => a - b));
  expect(new Set(orders).size).toBe(TIERS.reduce((sum, { divisions }) => sum + divisions, 0));
});

it("opens rewards by level, weeks and rank", () => {
  const open = (merit: Parameters<typeof isOpen>[1]): string[] => BANNERS.filter((banner) => isOpen(banner, merit)).map(({ key }) => key);
  expect(open({ experience: 0, fullWeeks: 0, peak: undefined })).toEqual(["sand", "cedar", "lapis"]);
  expect(open({ experience: 0, fullWeeks: 1, peak: 1660 })).toEqual(["sand", "cedar", "lapis", "crescent", "golden", "emerald"]);
});
