/** How much is drawn. What a player can set by hand; the named levels are fixed sets of it. */
export interface Detail {
  /** Pixels drawn for each point of the page, up to what the screen has. */
  sharpness: number;
  /** Width of the shadow picture in pixels. */
  shadows: number;
  /** Shares of the full amount of smoke and dust, and of wild plants. */
  particles: number;
  plants: number;
  /** Below this zoom buildings and plants are drawn with simpler models. 0 keeps the full ones. */
  simpler: number;
}

export const LEVELS = {
  low: { sharpness: 0.75, shadows: 1024, particles: 0.35, plants: 0.4, simpler: 0.7 },
  medium: { sharpness: 1, shadows: 2048, particles: 0.8, plants: 0.8, simpler: 0.45 },
  high: { sharpness: 2, shadows: 4096, particles: 1, plants: 1, simpler: 0.45 },
  ultra: { sharpness: 2, shadows: 8192, particles: 1.5, plants: 1.3, simpler: 0 },
} as const satisfies Record<string, Detail>;
export type Level = keyof typeof LEVELS;

/** A level, `auto` for one that gives way when the picture gets choppy, or a player's own choice. */
export type Quality = "auto" | Level | Detail;

/** Fine screens get a quarter more than asked for, and never more than two pixels for a point, which nobody sees. */
const FINE = 1.25;
export const pixelRatio = (sharpness: number, screen: number): number => Math.min(screen, 2, sharpness * (screen > 1 ? FINE : 1));
/** The sharpness that draws this share of the screen's pixels. */
export const sharpnessFor = (share: number, screen: number): number => (share * Math.min(screen, 2)) / (screen > 1 ? FINE : 1);

export const detailOf = (quality: Quality): Detail => (typeof quality === "object" ? quality : LEVELS[quality === "auto" ? "medium" : quality]);
