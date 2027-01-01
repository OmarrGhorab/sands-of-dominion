import type { Overlay } from "../game/contract";
import { PlayerRecord, Terrain } from "../generated/interface";
import { BUILDINGS } from "../generated/data";
import type { Buildings } from "./buildings";
import type { Ground } from "./ground";
import { clamp } from "./scale";

type Rgba = readonly [number, number, number, number];
const NONE: Rgba = [0, 0, 0, 0];

/** Two ends of a scale. The safe set also runs from dark to light, so it reads without color vision. */
const RAMPS = { plain: [[196, 64, 44], [236, 190, 70], [92, 178, 78]], safe: [[18, 38, 92], [150, 120, 118], [255, 233, 100]] } as const;

function ramp(share: number, safe: boolean): Rgba {
  const [low, middle, high] = safe ? RAMPS.safe : RAMPS.plain;
  const t = clamp(share, 0, 1) * 2;
  const [a, b] = t < 1 ? [low, middle] : [middle, high];
  const k = t < 1 ? t : t - 1;
  return [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * k).concat(255) as unknown as Rgba;
}

/**
 * Colors for an overlay. These show what the view holds, such as where fertile ground or tower cover lies. They are a
 * guide for the eye; the simulation decides what may be built and who is reached.
 */
export function overlayColors(overlay: Overlay, ground: Ground, buildings: Buildings, viewer: number, player: { words: Int32Array; at: number } | undefined, safe: boolean): ((tile: number) => Rgba) | undefined {
  const { size } = ground;
  const near = (wanted: (key: number) => number): Float32Array => {
    const reach = new Float32Array(size * size);
    for (const site of buildings.sites.values()) {
      const radius = site.owner === viewer && site.progress === 255 ? wanted(site.kind) : 0;
      if (radius <= 0) continue;
      const [cx, cy] = [site.x + site.w / 2, site.y + site.h / 2];
      for (let y = Math.max(0, Math.floor(cy - radius)); y < Math.min(size, cy + radius); y++) for (let x = Math.max(0, Math.floor(cx - radius)); x < Math.min(size, cx + radius); x++) {
        const share = 1 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / radius;
        if (share > 0) reach[y * size + x] = Math.max(reach[y * size + x]!, 0.35 + share * 0.65);
      }
    }
    return reach;
  };
  switch (overlay) {
    case "none": return undefined;
    case "fertility": return (tile) => {
      const terrain = ground.terrain[tile]!;
      return terrain === Terrain.fertile ? ramp(1, safe) : terrain === Terrain.grass ? ramp(0.6, safe) : terrain >= Terrain.shallow && terrain <= Terrain.deep ? NONE : ramp(0.05, safe);
    };
    case "water": {
      const reach = near((kind) => ({ water: 8, canal: 4, store: BUILDINGS[kind]!.key === "cistern" ? 9 : 0 } as Record<string, number>)[BUILDINGS[kind]!.role] ?? 0);
      return (tile) => (ground.terrain[tile]! >= Terrain.shallow && ground.terrain[tile]! <= Terrain.deep ? NONE : ramp(reach[tile]!, safe));
    }
    case "happiness": {
      const mood = player ? PlayerRecord.happiness(player.words, player.at) / 100 : 0.5;
      const comfort = near((kind) => (BUILDINGS[kind]!.happiness ? 9 : 0));
      const homes = near((kind) => (BUILDINGS[kind]!.role === "house" ? 2.5 : 0));
      return (tile) => (homes[tile]! > 0 ? ramp(mood * 0.7 + comfort[tile]! * 0.3, safe) : comfort[tile]! > 0 ? [...ramp(0.5 + comfort[tile]! * 0.5, safe).slice(0, 3), 130] as unknown as Rgba : NONE);
    }
    case "height": {
      let [low, high] = [255, 0];
      for (const h of ground.height) { low = Math.min(low, h); high = Math.max(high, h); }
      return (tile) => ramp((ground.height[tile]! - low) / Math.max(1, high - low), safe);
    }
    case "defense": {
      const reach = near((kind) => { const def = BUILDINGS[kind]!; return def.role === "tower" || def.role === "gate" || def.role === "keep" ? 7 + (def.height ?? 0) : def.role === "wall" && def.top ? 7 : 0; });
      return (tile) => (reach[tile]! > 0 ? ramp(reach[tile]!, safe) : ramp(0, safe));
    }
  }
}

