import { BUILDINGS, type BuildingKey } from "../../generated/data";
import type { MessageKey } from "../../localization";
import type { Hud } from "./context";

interface Hint { key: Extract<MessageKey, `hint.${string}`>; /** True once the player has done it. */ done: (hud: Hud, start: { x: number; y: number }) => boolean }

const kindOf = (key: BuildingKey): number => BUILDINGS.findIndex((def) => def.key === key);
const built = (...keys: BuildingKey[]) => ({ model }: Hud): boolean => keys.every((key) => model.buildings((kind, owner) => owner === model.viewer && kind === kindOf(key)).length > 0);
const anyOf = (...keys: BuildingKey[]) => (hud: Hud): boolean => keys.some((key) => built(key)(hud));

/** The first minutes of a realm, in the order they matter. Each step is checked against the real match. */
export const HINTS: readonly Hint[] = [
  { key: "hint.camera", done: ({ renderer }, start) => Math.hypot(renderer.camera.x - start.x, renderer.camera.y - start.y) > 4096 },
  { key: "hint.wood", done: built("lumber_camp") },
  { key: "hint.house", done: built("house") },
  { key: "hint.food", done: anyOf("orchard", "hunting_lodge", "wheat_farm", "fishing_dock", "livestock_farm") },
  { key: "hint.granary", done: built("granary") },
  { key: "hint.water", done: built("well") },
  { key: "hint.stone", done: built("stone_quarry") },
  { key: "hint.barracks", done: anyOf("barracks", "archery_range") },
  { key: "hint.recruit", done: ({ model }) => (model.me()?.army ?? 0) >= 5 },
  { key: "hint.select", done: ({ model }) => model.selection.peek().units.size >= 2 },
  { key: "hint.wall", done: ({ model }) => model.buildings((kind, owner) => owner === model.viewer && BUILDINGS[kind]!.role === "wall").length >= 8 },
  { key: "hint.ready", done: () => false },
];
