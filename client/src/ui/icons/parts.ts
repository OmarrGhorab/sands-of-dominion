/**
 * Building blocks for the icon set. Every icon is drawn on a 48 x 48 grid in two tones of the current colour, with
 * engraved lines cut out in the colour of the surface behind it (`--sod-icon-cut`).
 */

const n = (value: number): string => String(Math.round(value * 100) / 100);

/** Solid shape in the full tone. */
export const solid = (d: string): string => `<path d="${d}"/>`;
/** Solid shape in the second tone. */
export const soft = (d: string): string => `<path class="s" d="${d}"/>`;
/** Engraved line. */
export const cut = (d: string, width = 2): string => `<path class="c" stroke-width="${width}" d="${d}"/>`;
/** Engraved opening. */
export const hole = (d: string): string => `<path class="h" d="${d}"/>`;
/** Full-tone stroke. */
export const line = (d: string, width = 3): string => `<path class="l" stroke-width="${width}" d="${d}"/>`;
/** Second-tone stroke. */
export const softLine = (d: string, width = 3): string => `<path class="l s" stroke-width="${width}" d="${d}"/>`;

export const disc = (x: number, y: number, r: number): string => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;
export const holeDisc = (x: number, y: number, r: number): string => `<circle class="h" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;
export const ring = (x: number, y: number, r: number, width = 3): string => `<circle class="l" stroke-width="${width}" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;

export function place(content: string, x: number, y: number, scale = 1, turn = 0, flip = false): string {
  return `<g transform="translate(${n(x)} ${n(y)})${turn ? ` rotate(${turn})` : ""} scale(${flip ? n(-scale) : n(scale)} ${n(scale)})">${content}</g>`;
}

export const sabre = solid("M-2 9C-3 -2 -1 -11 7 -19C7.5 -8 5 1 2.4 9Z") + solid("M-6.5 8.5h13v3.2h-13Z") + line("M0 11v7", 3.2);

export const flame = (x: number, y: number, scale = 1): string => place(solid("M0 -14C6 -7 9 -3 9 4C9 10 5 14 0 14S-9 10 -9 4C-9 0 -7 -3 -4 -6C-4 -2 -2 -1 -1 -1C1 -5 1 -9 0 -14Z") + hole("M0 3C2 5 4 7 4 9.5C4 12 2 13 0 13S-4 12 -4 9.5C-4 7 -1 6 0 3Z"), x, y, scale);
export const coin = (x: number, y: number, r: number): string => disc(x, y, r) + `<circle class="c" stroke-width="1.5" cx="${n(x)}" cy="${n(y)}" r="${n(r * 0.68)}"/>` + holeDisc(x, y, r * 0.22);
