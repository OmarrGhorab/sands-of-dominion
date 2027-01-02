import { BUILDINGS, CHALLENGE, DUTIES, UNITS, type BuildingKey, type UnitKey } from "../generated/data.ts";
import type { Castle } from "./castle.ts";
import type { Building, Man } from "./draft.ts";

const building = (key: BuildingKey): number => BUILDINGS.findIndex((def) => def.key === key);
const unit = (key: UnitKey): number => UNITS.findIndex((def) => def.key === key);
const MIDDLE = CHALLENGE.yard;
/** From the keep to the walls. */
const REACH = 8;

export const keepAlone = (land: number): Castle => ({ land, buildings: [[building("keep"), MIDDLE - 3, MIDDLE - 3, 0]], men: [] });

/** Walls, four towers, a gate and a few men, for about a third of the purse: something to change instead of an empty yard. */
export function starterCastle(land: number): Castle {
  const near = MIDDLE - REACH, far = MIDDLE + REACH;
  const wall = building("sandstone_wall"), stairs = building("stairs"), tower = building("round_tower");
  const hold = DUTIES.indexOf("hold"), reserve = DUTIES.indexOf("reserve");
  const buildings: Building[] = [...keepAlone(land).buildings, ...[[near, near], [far, near], [near, far], [far, far]].map(([x, y]): Building => [tower, x! - 1, y! - 1, 0]), [building("gatehouse"), MIDDLE - 1, far - 1, 0]];
  const men: Man[] = [];
  for (let along = near + 2; along <= far - 2; along++) {
    for (const [x, y] of [[along, near], [along, far], [near, along], [far, along]] as const) {
      if (y === far && Math.abs(x - MIDDLE) < 2) continue;
      buildings.push([wall, x, y, 0]);
      if (along % 3 === 0) men.push([unit("archer"), x, y, 1, hold]);
    }
  }
  for (const [x, y] of [[near + 3, near + 1], [far - 1, near + 3], [far - 3, far - 1], [near + 1, far - 3]] as const) buildings.push([stairs, x, y, 0]);
  for (let i = -3; i <= 3; i += 2) for (const row of [3, 4]) men.push([unit("spearman"), MIDDLE + i, far - row, 0, reserve]);
  return { land, buildings, men };
}
