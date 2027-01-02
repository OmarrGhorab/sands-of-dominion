import type { Force, WarView } from "../../../conquest/war";
import { UNITS } from "../../../generated/data";
import { Reject } from "../../../generated/interface";
import type { MessageKey } from "../../../localization";
import { useText } from "../../context";

export const PERSON = 0;
export const men = (force: Force): number => force.reduce((sum, count) => sum + count, 0);
/** Kinds of which there is at least one. */
export const kindsOf = (...forces: readonly Force[]): number[] => UNITS.map((_, kind) => kind).filter((kind) => forces.some((force) => force[kind]! > 0));

/** Who the realms are. The person wears the colors of the first seat, as in a match. */
export function useRealms(view: WarView | undefined): { nameOf: (realm: number) => string; personalityOf: (realm: number) => number | undefined } {
  const text = useText();
  const personalityOf = (realm: number): number | undefined => (realm === PERSON ? undefined : view?.realms[realm]?.personality);
  return { personalityOf, nameOf: (realm) => { const lord = personalityOf(realm); return lord === undefined ? text.t("conquest.you") : text.lord(lord); } };
}

const REASONS: Partial<Record<number, MessageKey>> = { [Reject.tooExpensive]: "conquest.reject.tooExpensive", [Reject.limitReached]: "conquest.reject.limit", [Reject.queueFull]: "conquest.reject.queue" };
export const reasonKey = (reject: number): MessageKey => REASONS[reject] ?? "reject.unknown";
