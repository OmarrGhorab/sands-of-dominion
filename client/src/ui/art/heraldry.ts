import type { PersonalityKey } from "../../generated/data";

/**
 * Player colours and the device each ruler carries. Colours are paired with a distinct device everywhere they appear,
 * so a player is never told apart by hue alone.
 */
export const PLAYER_COLORS = ["#9F3030", "#2F5F9E", "#3F7D4E", "#C98A2B", "#6E4A93", "#2E8C8C", "#B9B2A0", "#4A4038", "#C7698F", "#93A83B"] as const;
/** Okabe-Ito based set for the colourblind setting, in the order in which the renderer dresses the realms. */
export const PLAYER_COLORS_COLORBLIND = ["#D55E00", "#0072B2", "#F0E442", "#4D4D4D", "#56B4E9", "#CC79A7", "#E8E2D4", "#009E73", "#6B3F1D", "#E69F00"] as const;
export const NEUTRAL_COLOR = "#8C7F6A";

export type Device = PersonalityKey | "crescent" | "gate" | "palm" | "star" | "horse" | "well" | "sabres" | "sun" | "dhow" | "lantern";
/** Device of a human player, by seat. */
export const SEAT_DEVICES: readonly Device[] = ["sun", "crescent", "palm", "star", "horse", "well", "sabres", "gate", "dhow", "lantern"];

// Each device is drawn on a 100 x 100 field in one metal, with `h` for lines cut back to the field.
const DEVICES: Record<Device, string> = {
  falcon: `<path d="M50 14c6 0 10 4 10 9l5 4-6 2c0 5-1 8 1 11 10-8 20-13 32-14-1 9-5 15-11 19 4 0 6 0 8-1-3 9-9 14-17 16 2 1 4 1 6 1-4 6-9 9-15 9l-5 1 7 15h-9l-2 6-4-4-4 4-2-6h-9l7-15-5-1c-6 0-11-3-15-9 2 0 4 0 6-1-8-2-14-7-17-16 2 1 4 1 8 1-6-4-10-10-11-19 12 1 22 6 32 14 2-3 0-6 0-12 0-5 4-9 9-9Z"/><circle class="h" cx="53" cy="23" r="2"/><path class="c" d="M44 48c4 3 8 3 12 0M44 56c4 3 8 3 12 0M33 40c-6-4-11-7-17-9M67 40c6-4 11-7 17-9"/>`,
  architect: `<path d="M24 88V62h8v6h6v-6h8v6h8v-6h8v6h6v-6h8v26Z"/><path class="l" d="M50 22L28 66M50 22L72 66M37 49a30 30 0 0 0 26 0" stroke-width="6"/><circle cx="50" cy="18" r="8"/><circle class="h" cx="50" cy="18" r="3"/><path class="h" d="M44 88V80q0-6 6-8q6 2 6 8v8Z"/>`,
  merchant: `<path class="l" d="M50 20V78M20 30H80" stroke-width="6"/><circle cx="50" cy="17" r="7"/><path d="M34 78h32v8H34ZM8 58h28c-1 10-7 14-14 14S9 68 8 58ZM64 58h28c-1 10-7 14-14 14s-13-4-14-14Z"/><path class="l" d="M21 30L10 58M21 30L34 58M79 30L66 58M79 30L90 58" stroke-width="2.6"/><circle cx="17" cy="53" r="6"/><circle cx="27" cy="53" r="6"/><circle cx="22" cy="46" r="6"/><path d="M78 40l7 9-7 9-7-9Z"/>`,
  scorpion: `<path d="M50 84c-9 0-13-7-13-15s5-15 13-15 13 7 13 15-4 15-13 15Z"/><path class="c" d="M38 64h24M37 71h26M40 78h20"/><path class="l" d="M50 56c0-10 18-9 18-22S54 16 46 20c-5 3-5 9-1 11" stroke-width="7"/><path d="M50 27l-12 8 2-13Z"/><path class="l" d="M38 62L22 54l-4 8M37 70l-18 2-3 9M40 78l-12 11M62 62l16-8 4 8M63 70l18 2 3 9M60 78l12 11" stroke-width="3.6"/><path class="l" d="M40 82c-6 8-14 8-18 4M60 82c6 8 14 8 18 4" stroke-width="5"/>`,
  iron_regent: `<path d="M26 40V22l10 9 14-17 14 17 10-9v18Z"/><path d="M24 45h52v10H24Z"/><path d="M30 60h40c0 14-7 22-20 29-13-7-20-15-20-29Z"/><path class="c" d="M50 60v27M33 70h34"/><circle class="h" cx="50" cy="50" r="2.4"/><circle class="h" cx="36" cy="50" r="2.4"/><circle class="h" cx="64" cy="50" r="2.4"/>`,
  sand_queen: `<path d="M50 12l5 12 11-7-2 13 13-1-8 10 12 5-12 5H31l-12-5 12-5-8-10 13 1-2-13 11 7Z"/><path d="M10 60c14-14 26-10 40-2s26 8 40-2v10c-14 10-26 8-40 1S24 58 10 70Z"/><path d="M10 76c14-12 26-8 40-1s26 7 40-2v9c-14 9-26 7-40 1s-26-7-40 3Z"/><circle class="h" cx="50" cy="38" r="5"/>`,
  raiders: `<path d="M14 84C30 70 44 50 52 20l6-8 3 10C60 52 42 76 22 90Z"/><path d="M58 90V52l26 8-7 8 7 8-20 2v12Z"/><path class="l" d="M12 74l16 16" stroke-width="6"/>`,
  sun: `<circle cx="50" cy="50" r="17"/><path d="M50 8l7 20H43ZM50 92l7-20H43ZM8 50l20-7v14ZM92 50l-20-7v14ZM20 20l19 9-10 10ZM80 20l-9 19-10-10ZM20 80l9-19 10 10ZM80 80l-19-9 10-10Z"/><circle class="c" cx="50" cy="50" r="10"/>`,
  crescent: `<path d="M60 12a38 38 0 1 0 22 60A34 34 0 1 1 60 12Z"/><path d="M68 32l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1Z"/>`,
  palm: `<path class="l" d="M50 88c-2-16 0-30 2-42" stroke-width="7"/><path d="M52 46C42 26 24 24 10 34c16 0 24 6 30 14-14-4-24 2-26 16 10-10 22-14 36-16 12 4 20 12 24 24 6-16-2-26-14-30 10-6 20-6 28-2C80 24 64 24 56 36c0-10-8-20-20-22 8 8 12 18 14 30Z"/>`,
  star: `<path d="M50 8l10 18 20-6-6 20 18 10-18 10 6 20-20-6-10 18-10-18-20 6 6-20L8 50l18-10-6-20 20 6Z"/><circle class="h" cx="50" cy="50" r="10"/>`,
  horse: `<path d="M46 10l8 10c20 8 32 28 32 66H40c0-16 10-22 10-36-8 4-12 6-19 13-6 4-15-1-16-9 7-12 13-32 27-40Z"/><circle class="h" cx="40" cy="38" r="3"/><path class="c" d="M58 28c12 14 17 34 17 58"/>`,
  well: `<path d="M50 10c14 18 24 30 24 46 0 15-10 26-24 26S26 71 26 56c0-16 10-28 24-46Z"/><path class="c" d="M36 56c1 9 6 14 13 15" stroke-width="5"/><path class="l" d="M14 90c8-5 14-5 20 0s12 5 18 0 12-5 18 0 12 4 16 0" stroke-width="5"/>`,
  sabres: `<path d="M20 14c20 10 36 30 46 52l-8 6C46 52 32 34 20 14Z"/><path d="M80 14C60 24 44 44 34 66l8 6C54 52 68 34 80 14Z"/><path class="l" d="M54 78l18-14M66 72l8 14M46 78L28 64M34 72l-8 14" stroke-width="6"/>`,
  gate: `<path d="M16 88V24h12v8h10v-8h24v8h10v-8h12v64Z"/><path class="h" d="M36 88V64q0-12 14-18q14 6 14 18v24Z"/><path class="l" d="M43 88V60M50 88V56M57 88V60M36 72h28" stroke-width="3"/>`,
  dhow: `<path d="M10 66h80c-4 14-13 22-24 22H34c-11 0-20-8-24-22Z"/><path d="M52 8C74 20 86 38 88 60H52Z"/><path d="M45 24v36H20c2-15 11-28 25-36Z"/><path class="c" d="M64 24c6 10 9 22 9 36M20 75h60"/>`,
  lantern: `<path class="l" d="M50 6V20" stroke-width="6"/><circle class="l" cx="50" cy="12" r="6" fill="none" stroke-width="4"/><path d="M32 36L50 17l18 19ZM28 39h44v7H28ZM31 49h38l7 27H24ZM22 79h56v10H22Z"/><path class="h" d="M50 52c7 8 9 11 9 15a9 9 0 0 1-18 0c0-4 2-7 9-15Z"/>`,
};

export function shade(color: string, amount: number): string {
  const value = parseInt(color.slice(1), 16);
  const channel = (shift: number): number => {
    const c = (value >> shift) & 255;
    return Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  };
  return `rgb(${channel(16)} ${channel(8)} ${channel(0)})`;
}
const isLight = (color: string): boolean => {
  const v = parseInt(color.slice(1), 16);
  return 0.3 * (v >> 16) + 0.59 * ((v >> 8) & 255) + 0.11 * (v & 255) > 140;
};

/** A device in one metal, within the 100 x 100 field of its drawing. `cut` shows through its engraved lines. */
export const engraved = (device: Device, metal: string, cut: string, transform: string): string =>
  `<g transform="${transform}" fill="${metal}" color="${metal}" style="--sod-icon-cut:${cut}" class="sod-art">${DEVICES[device]}</g>`;

/** A shield with a brass rim, parted field and engraved device. Returns the content of a 120 x 140 SVG. */
export function emblem(device: Device, color: string): string {
  const field = "M60 6C78 14 94 16 112 16C113 70 98 108 60 134C22 108 7 70 8 16C26 16 42 14 60 6Z";
  const metal = isLight(color) ? "#2A2116" : "#F0CE85";
  return `<path d="${field}" fill="${color}"/>`
    + `<path d="M60 6C78 14 94 16 112 16C113 70 98 108 60 134Z" fill="${shade(color, -0.24)}"/>`
    + `<path d="M14 22C30 22 46 19 60 13C74 19 90 22 106 22" fill="none" stroke="${shade(color, 0.3)}" stroke-width="1.5" opacity=".7"/>`
    + engraved(device, metal, shade(color, -0.12), "translate(21 25) scale(.78)")
    + `<path d="${field}" fill="none" stroke="#5E4526" stroke-width="7"/><path d="${field}" fill="none" stroke="#C4934D" stroke-width="4"/><path d="${field}" fill="none" stroke="#F0CE85" stroke-width="1" opacity=".8"/>`;
}
