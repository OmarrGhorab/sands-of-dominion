import { Color, Vector4 } from "three/webgpu";
import { Layer } from "./detail";

/** How a game material looks. `scale` is detail repeats per metre, `weather` how much sun, dust and damp it shows. */
interface Look { color: string; layer: number; scale: number; bump: number; rough: number; weather: number }

/** Order is the material id baked into model geometry. Names are the ones Bloodshot models use. */
const LOOKS = {
  stone: { color: "#D2AA6E", layer: Layer.stone, scale: 0.25, bump: 0.9, rough: 0.95, weather: 1 },
  stone_dark: { color: "#A98355", layer: Layer.brick, scale: 0.25, bump: 0.9, rough: 0.95, weather: 1 },
  plaster: { color: "#DDBC85", layer: Layer.plaster, scale: 0.25, bump: 0.6, rough: 0.97, weather: 1 },
  wood: { color: "#8A5D36", layer: Layer.wood, scale: 0.5, bump: 0.8, rough: 0.85, weather: 0.5 },
  wood_dark: { color: "#5B3D28", layer: Layer.wood, scale: 0.5, bump: 0.8, rough: 0.85, weather: 0.4 },
  thatch: { color: "#C79C58", layer: Layer.thatch, scale: 0.4, bump: 0.9, rough: 1, weather: 0.4 },
  tile: { color: "#4F8C98", layer: Layer.tile, scale: 0.5, bump: 0.8, rough: 0.5, weather: 0.35 },
  metal: { color: "#8F9296", layer: Layer.metal, scale: 0.8, bump: 0.5, rough: 0.38, weather: 0 },
  brass: { color: "#C08A3E", layer: Layer.metal, scale: 0.8, bump: 0.5, rough: 0.35, weather: 0 },
  cloth: { color: "#D9C39A", layer: Layer.cloth, scale: 0.5, bump: 0.6, rough: 0.95, weather: 0.2 },
  team: { color: "#FFFFFF", layer: Layer.cloth, scale: 0.5, bump: 0.6, rough: 0.9, weather: 0 },
  skin: { color: "#A8714A", layer: Layer.hide, scale: 1, bump: 0.1, rough: 0.7, weather: 0 },
  leather: { color: "#704A2C", layer: Layer.hide, scale: 1, bump: 0.3, rough: 0.7, weather: 0 },
  foliage: { color: "#6C8A3E", layer: Layer.leaf, scale: 0.7, bump: 0.7, rough: 0.8, weather: 0 },
  trunk: { color: "#8C6A45", layer: Layer.bark, scale: 0.6, bump: 0.9, rough: 0.95, weather: 0 },
  wheat: { color: "#DDAF4B", layer: Layer.thatch, scale: 0.5, bump: 0.7, rough: 0.9, weather: 0 },
  water: { color: "#2F97A0", layer: Layer.water, scale: 0.3, bump: 0.3, rough: 0.12, weather: 0 },
  glow: { color: "#FFB04A", layer: Layer.cloud, scale: 0.5, bump: 0, rough: 1, weather: 0 },
  dirt: { color: "#A67A4B", layer: Layer.soil, scale: 0.25, bump: 0.9, rough: 1, weather: 0 },
  hide: { color: "#87603C", layer: Layer.hide, scale: 0.5, bump: 0.3, rough: 0.8, weather: 0 },
  rock: { color: "#D3B789", layer: Layer.rock, scale: 0.22, bump: 0.8, rough: 0.97, weather: 0.4 },
} as const satisfies Record<string, Look>;

export type MaterialName = keyof typeof LOOKS;
export const MATERIAL_NAMES = Object.keys(LOOKS) as MaterialName[];
export const materialId = (name: string): number => MATERIAL_NAMES.indexOf(name as MaterialName);

export function materialTables(): { colors: Vector4[]; details: Vector4[] } {
  const looks = Object.values(LOOKS) as Look[];
  return {
    colors: looks.map((look) => { const c = new Color(look.color); return new Vector4(c.r, c.g, c.b, look.rough); }),
    details: looks.map((look) => new Vector4(look.layer, look.scale, look.bump, look.weather)),
  };
}

const TEAMS = ["#B0302A", "#2E5E9E", "#3F7D3A", "#C98A1E", "#6E3F8F", "#1E8A86", "#D8D0BC", "#2B2A30", "#D77FA1", "#A7BF3F"];
/** Okabe and Ito's set, ordered so that neighbours differ in lightness as well as in hue. */
const SAFE_TEAMS = ["#D55E00", "#0072B2", "#F0E442", "#1B1B1B", "#56B4E9", "#CC79A7", "#F2F2F2", "#009E73", "#6B3F1D", "#E69F00"];
const NEUTRAL_TEAM = "#9A8A6C";

export function teamColor(owner: number, colorblind: boolean, out = new Color()): Color {
  return out.set((colorblind ? SAFE_TEAMS : TEAMS)[owner] ?? NEUTRAL_TEAM);
}
