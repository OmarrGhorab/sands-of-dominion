import { Edit, edit } from "../game/edit.ts";
import { ARMIES, CHALLENGE, LANDS, UNITS, type ArmyKey, type UnitKey } from "../generated/data.ts";
import { Controller, Mode } from "../generated/interface.ts";

/** A castle as it is saved and shared. Tiles count from the north-west corner of the yard. */
export interface Castle {
  land: number;
  buildings: readonly (readonly [kind: number, x: number, y: number, rotation: number])[];
  men: readonly (readonly [kind: number, x: number, y: number, onTop: number, duty: number])[];
}
export interface LordCastle extends Castle { key: string; lord: number }

/** What attacks it. `side` is where the camp is: 0 in the north, and on with the clock. */
export interface Army { side: number; troops: readonly (readonly [kind: number, count: number])[] }

/** The seats of a challenge. */
export const ARMY_SEAT = 0;
export const CASTLE_SEAT = 1;
/** A world open for editing, and the challenge. */
const MODE = Mode.edit | Mode.challenge;

/** World tile of the corner of the yard. */
export const YARD_CORNER = CHALLENGE.size / 2 - CHALLENGE.yard;

/** The config words of a challenge. The castle always belongs to the computer: its garrison keeps it alone. */
export function challengeWords(land: number, attacker: number = Controller.human): number[] {
  const { map, seed } = LANDS[land]!;
  return [CHALLENGE.size, seed, 0, map, 2, 100, 0, MODE, attacker, 0, 0, 3, Controller.computer, 1, 0, 3];
}

const tile = (x: number, y: number): number => (x + YARD_CORNER) | ((y + YARD_CORNER) << 16);

export const buildingEdit = ([kind, x, y, rotation]: Castle["buildings"][number]): number[] => edit(Edit.building, kind | (CASTLE_SEAT << 8) | (rotation << 16), tile(x, y));
export const manEdit = ([kind, x, y, onTop, duty]: Castle["men"][number]): number[] => edit(Edit.units, kind | (CASTLE_SEAT << 8) | (1 << 16), tile(x, y), onTop | (duty << 8));
/** Buildings first, because men stand on them. */
export const castleEdits = ({ buildings, men }: Castle): number[][] => [...buildings.map(buildingEdit), ...men.map(manEdit)];
export const armyEdits = ({ side, troops }: Army): number[][] => troops.map(([kind, count]) => edit(Edit.army, kind | (count << 16), side));

const unit = (key: UnitKey): number => UNITS.findIndex((one) => one.key === key);
/** An army from the list, drawn up with those who fight hand to hand in front. */
export function readyArmy(key: ArmyKey, side: number): Army {
  const { troops } = ARMIES.find((army) => army.key === key)!;
  return { side, troops: marshal(Object.entries(troops).map(([name, count]) => [unit(name as UnitKey), count] as const)) };
}
/** The engine puts each kind behind the one before. */
export const marshal = (troops: Army["troops"]): Army["troops"] => [...troops].filter(([, count]) => count > 0).sort(([a], [b]) => rank(a) - rank(b) || a - b);
const rank = (kind: number): number => { const { class: group, projectile } = UNITS[kind]!; return group === "siege" ? 3 : group === "support" ? 2 : projectile ? 1 : 0; };
