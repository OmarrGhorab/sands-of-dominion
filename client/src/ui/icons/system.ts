import { coin, cut, disc, flame, hole, holeDisc, line, place, ring, sabre, soft, softLine, solid } from "./parts";

const check = line("M7 25L18 37L41 10", 6);
export const COMMAND_ICONS = {
  rally: line("M14 46V3", 3.4) + solid("M15 4H42L34 13L42 22H15Z") + soft("M4 44H24V47H4Z"),
  pause: solid("M10 6H20V42H10ZM28 6H38V42H28Z"),
  play: solid("M11 4L42 24L11 44Z"),
  attack: place(sabre, 17, 22, 1.05, 30, true) + place(sabre, 31, 22, 1.05, -30),
} as const;

export const SYSTEM_ICONS = {
  lock: solid("M8 21H40V45H8Z") + line("M14 21V14A10 10 0 0 1 34 14V21", 4.4) + holeDisc(24, 31, 3.6) + cut("M24 32V39", 3),
  check, cross: line("M10 10L38 38M38 10L10 38", 6),
  missing: ring(24, 24, 19, 4) + line("M16 16L32 32M32 16L16 32", 4),
  fire: flame(24, 25, 1.6),
  warning: solid("M24 3L46 43H2Z") + cut("M24 17V29", 4.4) + holeDisc(24, 36, 2.6),
  alarm: solid("M24 5C33 9 33 20 37 33H11C15 20 15 9 24 5Z") + solid("M8 35H40V39H8Z") + disc(24, 42, 3.4) + softLine("M7 12C3 17 3 24 5 29M41 12C45 17 45 24 43 29", 3),
  tunnel: solid("M3 44V24A21 21 0 0 1 45 24V44Z") + hole("M13 44V27A11 11 0 0 1 35 27V44Z"),
  info: disc(24, 24, 20) + holeDisc(24, 14, 3.2) + cut("M24 22V36", 5.4),
  coin: coin(24, 24, 19),
  saveFile: soft("M6 30H14V40H34V30H42V46H6Z") + line("M24 4V28", 5) + solid("M12 20H36L24 34Z"),
  openFile: solid("M4 10H18L22 15H43V21H4Z") + soft("M4 23H47L41 42H4Z") + line("M24 26V36", 3) + solid("M17 32L24 40L31 32Z"),
  language: ring(24, 24, 20, 3) + softLine("M24 4C12 14 12 34 24 44M24 4C36 14 36 34 24 44", 2.6) + line("M4 24H44M8 13H40M8 35H40", 2.2),
  back: solid("M20 6V16H44V32H20V42L3 24Z"),
  next: line("M16 6L34 24L16 42", 6),
  up: line("M6 32L24 14L42 32", 6),
  plus: line("M24 7V41M7 24H41", 6),
  minus: line("M7 24H41", 6),
  skull: solid("M24 4C36 4 43 12 43 22C43 29 39 33 35 35V44H13V35C9 33 5 29 5 22C5 12 12 4 24 4Z") + holeDisc(16, 22, 4.6) + holeDisc(32, 22, 4.6) + hole("M24 27L27 33H21Z") + cut("M20 38v6M28 38v6", 2),
  link: line("M4 30H12M36 30H44", 3) + soft("M12 22H20V38H12ZM28 22H36V38H28Z") + line("M22 12L26 6M14 14L9 9M34 14L39 9", 3),
  send: solid("M3 6L46 24L3 42L10 26L28 24L10 22Z"),
} as const;
