import { DIFFICULTIES } from "../../generated/data";
import { MapKind } from "../../generated/interface";
import type { MessageKey } from "../../localization";

export const MAP_KEYS: Record<number, MessageKey> = {
  [MapKind.oasis]: "map.oasis", [MapKind.riverValley]: "map.river", [MapKind.desert]: "map.desert", [MapKind.mountainPass]: "map.pass", [MapKind.coast]: "map.coast", [MapKind.plains]: "map.plains", [MapKind.showcase]: "map.showcase",
};
export const SIZE_KEYS: Record<number, MessageKey> = { 96: "size.small", 128: "size.medium", 192: "size.large", 256: "size.huge", 320: "size.giant" };
export const DIFFICULTY_KEYS = DIFFICULTIES.map((key) => `difficulty.${key}` as const);
