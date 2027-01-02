import type { BuildingDef, MechanicKey, UnitKey } from "../generated/data.ts";
import { Mechanic } from "../generated/interface.ts";

/** Rules that a match may have or not, such as the weather. A new one needs a line in the interface schema, its texts and nothing here. */
export type { MechanicKey };
export const MECHANICS = Object.keys(Mechanic) as MechanicKey[];

const BITS: Readonly<Record<string, number>> = Mechanic;
/** What a new match plays with. */
export const ALL_MECHANICS = Object.values(BITS).reduce((all, bit) => all | bit, 0);

/** Whom a building trains in a match, which can depend on what the match plays with. */
export function trainsIn({ trains = [], trains_with = {} }: BuildingDef, plays: (key: MechanicKey) => boolean): readonly UnitKey[] {
  return [...trains, ...MECHANICS.flatMap((key) => (plays(key) ? trains_with[key] ?? [] : []))];
}

/** `options` is what the players chose, or the word of the same name in a view. */
export const hasMechanic = (options: number, key: MechanicKey): boolean => (options & BITS[key]!) !== 0;
export const withMechanic = (options: number, key: MechanicKey, on: boolean): number => (on ? options | BITS[key]! : options & ~BITS[key]!);
