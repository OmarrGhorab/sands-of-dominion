import { expect, test } from "vitest";
import { BUILDINGS } from "../generated/data";
import { trainsIn } from "./mechanics";

test("the siege workshop trains engineers where there are tunnels to dig", () => {
  const workshop = BUILDINGS.find((def) => def.key === "siege_workshop")!;
  expect(trainsIn(workshop, () => false)).toEqual(workshop.trains);
  expect(trainsIn(workshop, () => true)).toEqual([...workshop.trains!, "engineer"]);
  expect(trainsIn(BUILDINGS.find((def) => def.key === "house")!, () => true)).toEqual([]);
});
