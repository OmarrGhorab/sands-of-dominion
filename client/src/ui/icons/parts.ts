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
export const softDisc = (x: number, y: number, r: number): string => `<circle class="s" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;
export const holeDisc = (x: number, y: number, r: number): string => `<circle class="h" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;
export const ring = (x: number, y: number, r: number, width = 3): string => `<circle class="l" stroke-width="${width}" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;

export function place(content: string, x: number, y: number, scale = 1, turn = 0, flip = false): string {
  return `<g transform="translate(${n(x)} ${n(y)})${turn ? ` rotate(${turn})` : ""} scale(${flip ? n(-scale) : n(scale)} ${n(scale)})">${content}</g>`;
}

/** Outline of a wall block with `teeth` merlons along its top. */
export function battlement(x: number, top: number, width: number, bottom: number, teeth: number, tooth = 4): string {
  const step = width / (2 * teeth - 1);
  let d = `M${n(x)} ${n(bottom)}V${n(top)}`;
  for (let i = 0; i < teeth; i++) d += `h${n(step)}${i < teeth - 1 ? `v${tooth}h${n(step)}v${-tooth}` : ""}`;
  return `${d}V${n(bottom)}Z`;
}
/** Outline of a pointed-arch opening standing on `base`. */
export function arch(x: number, base: number, width: number, height: number): string {
  const half = width / 2;
  const spring = base - height + half;
  return `M${n(x - half)} ${n(base)}V${n(spring)}Q${n(x - half)} ${n(spring - half * 0.7)} ${n(x)} ${n(base - height)}Q${n(x + half)} ${n(spring - half * 0.7)} ${n(x + half)} ${n(spring)}V${n(base)}Z`;
}
export const box = (x: number, y: number, width: number, height: number): string => `M${n(x)} ${n(y)}h${n(width)}v${n(height)}h${n(-width)}Z`;

/** Courses of masonry as engraved lines. */
export function courses(x: number, y: number, width: number, rows: number, gap: number): string {
  let d = "";
  for (let i = 0; i < rows; i++) {
    d += `M${n(x)} ${n(y + i * gap)}h${n(width)}`;
    if (i < rows - 1) d += `M${n(x + width * (i % 2 ? 0.33 : 0.66))} ${n(y + i * gap)}v${n(gap)}`;
  }
  return cut(d, 1.6);
}

export function wheel(x: number, y: number, r: number): string {
  const d = r * 0.7;
  return ring(x, y, r, 2.6) + line(`M${n(x - r)} ${n(y)}h${n(r * 2)}M${n(x)} ${n(y - r)}v${n(r * 2)}M${n(x - d)} ${n(y - d)}l${n(d * 2)} ${n(d * 2)}M${n(x + d)} ${n(y - d)}l${n(-d * 2)} ${n(d * 2)}`, 1.4) + disc(x, y, r * 0.3);
}

// Weapons stand upright around their own origin and are turned into place with `place`.
export const sword = solid("M-2.4 8L-2.4 -15L0 -20L2.4 -15L2.4 8Z") + cut("M0 -15V5", 1.1) + solid("M-7 8h14v3.4h-14Z") + solid("M-1.7 11h3.4v6h-3.4Z") + disc(0, 18.5, 2.6);
export const sabre = solid("M-2 9C-3 -2 -1 -11 7 -19C7.5 -8 5 1 2.4 9Z") + solid("M-6.5 8.5h13v3.2h-13Z") + line("M0 11v7", 3.2);
export const spear = line("M0 22V-10", 2.6) + solid("M0 -22L4.6 -12L0 -6L-4.6 -12Z");
export const arrow = line("M0 18V-12", 2.2) + solid("M0 -20L4.4 -11H-4.4Z") + solid("M0 10l4.6 4v6L0 16.5L-4.6 20v-6Z");
export const bow = line("M-4 -18C8 -12 8 12 -4 18", 3.4) + line("M-4 -18V18", 1.3);
export const axe = line("M0 21V-19", 2.8) + solid("M1 -17C7 -20 12 -18 14 -15C11 -11 11 -7 14 -3C9 -1 5 -2 1 -5Z");
export const hammer = line("M0 19V-8", 3.2) + solid("M-9 -17h18v9h-18Z") + cut("M-4 -17v9", 1.4);
export const pickaxe = line("M0 20V-12", 3) + solid("M-16 -6C-10 -15 10 -15 16 -6C8 -10 -8 -10 -16 -6Z");
export const shield = solid("M0 -13C5 -10 9 -9.5 12 -9.5C12 3 8 11 0 15C-8 11 -12 3 -12 -9.5C-9 -9.5 -5 -10 0 -13Z") + cut("M0 -9V11M-9 0H9", 1.8);
export const crossbow = line("M0 20V-14", 3.6) + line("M-15 -4C-10 -13 10 -13 15 -4", 3.2) + line("M-15 -4L0 3L15 -4", 1.3);

/** Head and shoulders. */
export const shoulders = solid("M6 46C6 36 12 32.5 19 31L24 34L29 31C36 32.5 42 36 42 46Z") + cut("M19 32.5L24 46L29 32.5", 1.6);
export const face = softDisc(24, 21, 7.5);

/** Horse head facing left. `armor` adds a plated face. */
export function horse(armor = false): string {
  return solid("M22 4L26 9C35 12 42 22 42 46H19C19 38 24 35 24 28C20 30 18 31 14.5 34.5C12 36 7 34 6.5 30C10 24 13 14 20 10Z")
    + holeDisc(18.5, 17.5, 1.5)
    + (armor ? cut("M14 21L23 25M11.5 26L18.5 29M27 15C33 22 35 32 35 46M28 24h6M30 33h6", 1.7) : cut("M28 13C34 20 36.5 30 36.5 44M9 30.5l2.6 1", 1.8));
}

export const palm = line("M24 46C23 36 24 28 26 21", 3.4) + solid("M26 21C20 12 12 11 6 16C13 15 18 18 21 23C14 21 9 24 8 31C13 26 19 24 26 22C32 24 37 27 39 33C41 25 36 21 31 20C35 17 40 17 44 19C40 11 32 11 28 17C28 11 24 6 18 6C22 10 24 15 26 21Z");
export const flame = (x: number, y: number, scale = 1): string => place(solid("M0 -14C6 -7 9 -3 9 4C9 10 5 14 0 14S-9 10 -9 4C-9 0 -7 -3 -4 -6C-4 -2 -2 -1 -1 -1C1 -5 1 -9 0 -14Z") + hole("M0 3C2 5 4 7 4 9.5C4 12 2 13 0 13S-4 12 -4 9.5C-4 7 -1 6 0 3Z"), x, y, scale);
/** Outline of an eight-pointed star. */
function starPath(x: number, y: number, r: number): string {
  let d = "";
  for (let i = 0; i < 16; i++) {
    const turn = (i * Math.PI) / 8 - Math.PI / 2;
    const reach = i % 2 ? r * 0.62 : r;
    d += `${i ? "L" : "M"}${n(x + Math.cos(turn) * reach)} ${n(y + Math.sin(turn) * reach)}`;
  }
  return `${d}Z`;
}
export const star = (x: number, y: number, r: number): string => solid(starPath(x, y, r));
export const starHole = (x: number, y: number, r: number): string => hole(starPath(x, y, r));
export const crescent = (x: number, y: number, r: number): string => place(solid("M4 -9.2A10 10 0 1 0 4 9.2A9.6 9.6 0 0 1 4 -9.2Z"), x, y, r / 10);
export const coin = (x: number, y: number, r: number): string => disc(x, y, r) + `<circle class="c" stroke-width="1.5" cx="${n(x)}" cy="${n(y)}" r="${n(r * 0.68)}"/>` + holeDisc(x, y, r * 0.22);
export const house = (x: number, y: number, width: number, height: number): string => solid(box(x, y, width, height)) + solid(box(x - 1.5, y - 2.5, width + 3, 4)) + cut(`M${n(x)} ${n(y + 2.6)}h${n(width)}`, 1.3);
export const ground = soft("M2 42.5h44v3.5H2Z");
