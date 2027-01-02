import { BUILDINGS, GOODS, TECHNOLOGIES, type BuildingKey, type Category, type GoodKey, type TechnologyKey } from "../../generated/data";
import { COMMAND_ICONS, SYSTEM_ICONS } from "./system";

const TECHNOLOGY_PICTURES: Record<TechnologyKey, string> = {
  crop_rotation: "buildings/wheat_farm", better_carts: "buildings/cart", masonry: "orders/repair", irrigation: "buildings/irrigation_canal", coinage: "goods/gold",
  tempered_blades: "goods/swords", composite_bows: "goods/bows", lamellar_armor: "goods/metal_armor", horse_breeding: "goods/horses", counterweights: "buildings/trebuchet",
};
const CATEGORY_PICTURES: Record<Category, string> = {
  castle: "buildings/great_tower", industry: "buildings/blacksmith", farming: "goods/wheat", town: "buildings/house", military: "orders/military", siege: "buildings/trebuchet",
};
/** Made for the menus and named after what they stand for, by `studio/characters/entries.py`. */
const MENU_PICTURES = [
  "accessibility", "alliance", "bag", "campaign", "chat", "controls", "credits", "crown", "eye", "graphics", "heart", "history", "hourglass", "load", "maps", "online", "restart", "save",
  "moon", "settings", "sound", "stamina", "sun", "surrender", "trophy", "rain", "sandstorm", "drought",
] as const;
/** Pictures that stand for something else as well. */
const OTHER_PICTURES = {
  "unit.medic": "units/medic", "unit.caravan": "units/caravan", "unit.lion": "units/lion",
  army: "orders/military", casualties: "goods/casualties", demolish: "orders/demolish", diplomacy: "orders/diplomacy", food: "goods/food", friends: "goods/population", guard: "orders/guard",
  happiness: "goods/happiness", jobs: "goods/jobs", leave: "orders/openGate", morale: "orders/rally", objectives: "orders/rally", paused: "orders/pauseWork", population: "goods/population",
  research: "orders/research", showcase: "buildings/keep", skirmish: "goods/swords", storage: "buildings/warehouse", trade: "orders/trade", tutorial: "orders/research", worker: "goods/population",
} as const;

export type IconName =
  | `building.${BuildingKey}` | `good.${GoodKey}` | `technology.${TechnologyKey}` | `category.${Category}` | (typeof MENU_PICTURES)[number] | keyof typeof OTHER_PICTURES
  | `command.${keyof typeof COMMAND_ICONS}` | keyof typeof SYSTEM_ICONS;

const prefixed = (prefix: string, icons: Record<string, string>): [string, string][] => Object.entries(icons).map(([key, art]) => [`${prefix}.${key}`, art]);

/** What could stand on a table is a picture, made from models by `studio/characters`. Files in `client/public`, without their ending. */
export const PICTURES: Partial<Record<IconName, string>> = Object.fromEntries([
  ...BUILDINGS.map(({ key }) => [`building.${key}`, `buildings/${key}`]), ...GOODS.map(({ key }) => [`good.${key}`, `goods/${key}`]),
  ...prefixed("technology", TECHNOLOGY_PICTURES), ...prefixed("category", CATEGORY_PICTURES), ...MENU_PICTURES.map((key) => [key, `menu/${key}`]), ...Object.entries(OTHER_PICTURES),
]);

/** Signs, such as arrows and check marks, are drawn in the color of the text around them. */
export const ICONS: Partial<Record<IconName, string>> = Object.fromEntries([...prefixed("command", COMMAND_ICONS), ...Object.entries(SYSTEM_ICONS)]);

export const buildingIcon = (kind: number): IconName => `building.${BUILDINGS[kind]!.key}`;
export const goodIcon = (good: number): IconName => `good.${GOODS[good]!.key}`;
export const technologyIcon = (technology: number): IconName => `technology.${TECHNOLOGIES[technology]!.key}`;
