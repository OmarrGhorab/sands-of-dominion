import { BUILDINGS, CATEGORY_OFFICE } from "../generated/data";
import { COMMAND_OFFICE, OFFICE_BY_BUILDING, Office } from "../generated/interface";
import type { MatchPlayer, Office as OfficeName, Person } from "../network/online/messages";

export type { OfficeName };
export const OFFICES: readonly OfficeName[] = ["vizier", "general"];
export const otherOffice = (office: OfficeName): OfficeName => (office === "vizier" ? "general" : "vizier");

/** A castle with a second ruler, as one of the two sees it. */
export interface SharedCastle { office: OfficeName; partner: Person }

/**
 * Whose task a command is when two people share a castle. `kind` is the building it is about, which matters for some.
 * Undefined means that either may give it. The engine decides; this is for showing it beforehand.
 */
export function officeOf(command: number, kind?: number): OfficeName | undefined {
  const office = COMMAND_OFFICE[command];
  if (office === OFFICE_BY_BUILDING) return kind === undefined ? undefined : CATEGORY_OFFICE[BUILDINGS[kind]!.category];
  return office === Office.vizier ? "vizier" : office === Office.general ? "general" : undefined;
}

/** The castle of `user`, if it is shared. */
export function sharedBy({ user, name, look, partner, office }: MatchPlayer, me: string | undefined): SharedCastle | undefined {
  if (!partner || !user) return undefined;
  if (user === me) return { office, partner };
  return partner.id === me ? { office: otherOffice(office), partner: { id: user, name, look } } : undefined;
}
