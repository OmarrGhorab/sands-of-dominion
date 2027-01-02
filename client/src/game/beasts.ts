import { UNITS } from "../generated/data";

/** Wild animals are units that belong to nobody and take no orders. */
export const isBeast = (kind: number): boolean => UNITS[kind]?.class === "beast";
/** Those that attack people, whom soldiers of every side may fight. */
export const isPredator = (kind: number): boolean => isBeast(kind) && UNITS[kind]!.damage > 0;
