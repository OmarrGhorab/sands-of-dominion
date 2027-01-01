import { BUILDINGS, GOODS, TECHNOLOGIES, type BuildingKey, type Category, type GoodKey, type TechnologyKey } from "../../generated/data";
import type { Formation } from "../../generated/interface";
import { CATEGORY_ICONS, COMMAND_ICONS, FORMATION_ICONS, SYSTEM_ICONS, TECHNOLOGY_ICONS } from "./system";
import { BUILDING_ICONS, GOOD_ICONS, UNIT_ICONS } from "./world";

export type IconName =
  | `building.${BuildingKey}` | "unit.medic" | "unit.caravan" | `good.${GoodKey}` | `technology.${TechnologyKey}` | `category.${Category}`
  | `formation.${keyof typeof Formation}` | `command.${keyof typeof COMMAND_ICONS}` | keyof typeof SYSTEM_ICONS;

const prefixed = (prefix: string, icons: Record<string, string>): [string, string][] => Object.entries(icons).map(([key, art]) => [`${prefix}.${key}`, art]);

export const ICONS = Object.fromEntries([
  ...prefixed("building", BUILDING_ICONS), ["unit.medic", UNIT_ICONS.medic], ["unit.caravan", UNIT_ICONS.caravan], ...prefixed("good", GOOD_ICONS), ...prefixed("technology", TECHNOLOGY_ICONS),
  ...prefixed("category", CATEGORY_ICONS), ...prefixed("formation", FORMATION_ICONS), ...prefixed("command", COMMAND_ICONS), ...Object.entries(SYSTEM_ICONS),
]) as Record<IconName, string>;

export const buildingIcon = (kind: number): IconName => `building.${BUILDINGS[kind]!.key}`;
export const goodIcon = (good: number): IconName => `good.${GOODS[good]!.key}`;
export const technologyIcon = (technology: number): IconName => `technology.${TECHNOLOGIES[technology]!.key}`;
