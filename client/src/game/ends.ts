import { BALANCE } from "../generated/data.ts";
import { Mode } from "../generated/interface.ts";

/** How a match can end besides the fall of every other keep. The rules themselves are in the engine. */
export interface Ends {
  /** Every few days the weakest realm falls, and nobody makes peace. */
  reckoning: boolean;
  /** Most of the free villages and towers, held for some days, win. */
  land: boolean;
  /** So does a treasury of this size. */
  riches: boolean;
}

export const BY_FORCE: Ends = { reckoning: false, land: false, riches: false };
export const ENDS = Object.keys(BY_FORCE) as (keyof Ends)[];
/** What the explanation of each needs to know. */
export const TERMS = {
  reckoning: { day: BALANCE.reckoning_first_day, count: BALANCE.reckoning_every_days },
  land: { count: BALANCE.land_days },
  riches: { gold: BALANCE.riches_gold, count: BALANCE.riches_days },
} as const;

export const modeBits = (ends: Ends): number => ENDS.reduce((mode, end) => mode | (ends[end] ? Mode[end] : 0), 0);
