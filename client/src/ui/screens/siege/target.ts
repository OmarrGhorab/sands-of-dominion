import type { Army, Castle } from "../../../challenge/castle";
import { LORD_CASTLES } from "../../../generated/castles";
import type { Localization } from "../../../localization";

/** A castle that can be attacked. Without `castle` only the server knows it. */
export interface Target {
  name?: string;
  castle?: Castle;
  /** Where the server keeps it. Attacks there count. */
  code?: string;
  /** Its place on the shelf, for one that was built here. */
  own?: string;
}
/** An attack that this computer runs, and counts for nobody. */
export interface Assault { target: Target & { name: string; castle: Castle }; army: Army }

export const lordTargets = (text: Localization): (Target & { lord: number })[] => LORD_CASTLES.map((castle) => ({ name: text.t(`siege.castle.${castle.key as "scorpion"}`), castle, code: castle.key.toUpperCase(), lord: castle.lord }));
/** The server knows the castles of the lords by their keys. */
export function nameOfCastle(text: Localization, name: string): string {
  const lord = LORD_CASTLES.find(({ key }) => key === name);
  return lord ? text.t(`siege.castle.${lord.key as "scorpion"}`) : name;
}
