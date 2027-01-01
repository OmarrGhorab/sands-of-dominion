import type { BuildingKey, GoodKey } from "../../generated/data";
import {
  arch, arrow, axe, battlement, bow, box, courses, crescent, crossbow, cut, disc, face, flame, ground, hammer, hole, holeDisc,
  horse, house, line, palm, pickaxe, place, ring, shield, shoulders, soft, softDisc, softLine, solid, spear, sword, wheel,
} from "./parts";

const ear = (x: number, y: number, scale: number, turn = 0): string => place(
  line("M0 20V-8", 2.2) + [-8, -2, 4].map((at) => solid(`M0 ${at + 4}C-7 ${at + 3} -7 ${at - 3} -6 ${at - 5}C-2 ${at - 3} 0 ${at} 0 ${at + 4}C0 ${at} 2 ${at - 3} 6 ${at - 5}C7 ${at - 3} 7 ${at + 3} 0 ${at + 4}Z`)).join("") + solid("M0 -18C3 -14 3 -11 0 -7C-3 -11 -3 -14 0 -18Z"), x, y, scale, turn);
const log = (x: number, y: number): string => soft(`M${x} ${y - 5}H44V${y + 5}H${x}Z`) + disc(x, y, 6) + `<circle class="c" stroke-width="1.5" cx="${x}" cy="${y}" r="3.2"/>`;
const sack = solid("M17 8C19 11 29 11 31 8L33 4H15ZM17 13C10 20 7 27 7 34C7 42 12 45 24 45S41 42 41 34C41 27 38 20 31 13C27 15 21 15 17 13Z");

export const GOOD_ICONS: Record<GoodKey, string> = {
  gold: soft("M4 33a13 6 0 0 0 26 0v5a13 6 0 0 1-26 0Z") + `<ellipse cx="17" cy="32" rx="13" ry="6.4"/>` + soft("M18 20a13 6 0 0 0 26 0v6a13 6 0 0 1-13 6.6C30 27 24 25 18 24.5Z") + `<ellipse cx="31" cy="18" rx="13" ry="6.6"/>` + `<ellipse class="c" stroke-width="1.6" cx="31" cy="18" rx="8.2" ry="3.7"/><ellipse class="c" stroke-width="1.6" cx="17" cy="32" rx="8.2" ry="3.6"/>`,
  wood: log(15, 15) + log(9, 30) + log(22, 30) + softLine("M6 42h36", 3),
  stone: solid("M24 5L43 14L24 23L5 14Z") + soft("M5 17L22.5 25.5V44L5 35Z") + solid("M43 17L25.5 25.5V44L43 35Z") + cut("M25.5 35L43 26.5M34 21.5v9", 1.5),
  iron: solid("M14 10H34L40 20H8Z") + soft("M8 21.5H40V26H8Z") + solid("M8 29H22L26 39H2Z") + soft("M2 40.5H26V44H2Z") + solid("M28 29H41L46 39H28.5Z") + soft("M28.5 40.5H46V44H28.5Z"),
  water: solid("M24 3C33 15 39 22 39 31C39 40 32 45 24 45S9 40 9 31C9 22 15 15 24 3Z") + cut("M15.5 31C16 36 19 39 23 39.5", 2.6),
  wheat: ear(24, 25, 1.05) + ear(12, 28, 0.85, -14) + ear(36, 28, 0.85, 14),
  flour: sack + cut("M17 11.5h14", 2) + place(hole("M0 8V-8M0 0") + cut("M0 9V-4M0 4C-5 3 -6 0 -6 -3M0 4C5 3 6 0 6 -3M0 -2C-3 -3 -4 -6 -3 -9M0 -2C3 -3 4 -6 3 -9", 2), 24, 30),
  bread: solid("M4 27C4 16 13 11 24 11S44 16 44 27C44 31 42 33 40 33H8C6 33 4 31 4 27Z") + soft("M8 35H40L38 40H10Z") + cut("M14 17l5 9M23 15l5 9M32 16.5l4.5 8", 2.2),
  meat: solid("M29 5C39 4 45 12 42 21C39 30 29 33 22 33L17 28C15 20 19 7 29 5Z") + line("M19 30L10 39", 4.4) + disc(7, 38, 4) + disc(11, 42, 4) + cut("M30 11C36 11 38 15 37 19", 2.2),
  fruit: solid("M24 13C36 10 43 18 42 28C41 39 32 45 24 45S7 39 6 28C5 18 12 10 24 13Z") + solid("M18 12L16 3L21 7L24 2L27 7L32 3L30 12C26 14 22 14 18 12Z") + hole("M25 21C31 20 36 24 35 30C34 35 29 37 25 34Z") + disc(28.5, 26, 1.7) + disc(32, 29, 1.7) + disc(28.5, 31, 1.7),
  fish: solid("M4 24C11 13 24 11 34 21L44 13C42 20 42 28 44 35L34 27C24 37 11 35 4 24Z") + holeDisc(12, 22, 1.8) + cut("M19 16C22 21 22 27 19 32M26 20c1 3 1 5 0 8", 1.8),
  cheese: solid("M4 23L30 8C39 9 44 15 44 23Z") + solid("M4 26H44V39H4Z") + holeDisc(14, 32, 3.2) + holeDisc(28, 34, 2.6) + holeDisc(36, 29, 2) + holeDisc(31, 17, 2.6),
  swords: place(sword, 25, 23, 1.12, 45),
  spears: place(spear, 15, 24, 1, -14) + place(spear, 24, 24, 1.05) + place(spear, 33, 24, 1, 14),
  bows: place(bow, 20, 24, 1.15) + place(arrow, 27, 24, 0.95, 90),
  crossbows: place(crossbow, 24, 25, 1.15),
  shields: place(shield, 24, 23, 1.5),
  leather_armor: solid("M14 5L19 9C22 12 26 12 29 9L34 5L44 13L38 21V43H10V21L4 13Z") + cut("M24 13V43M20 18h8M20 25h8M20 32h8", 1.8),
  metal_armor: solid("M14 5L19 9C22 12 26 12 29 9L34 5L44 13L38 21V37L24 45L10 37V21L4 13Z") + cut("M10 21C18 26 30 26 38 21M10 28C18 33 30 33 38 28M10 35C18 40 30 40 38 35M24 13v10", 1.8),
  horses: horse(),
  siege_parts: wheel(17, 30, 13) + solid("M24 4h20v7H24Z") + cut("M30 4v7M38 4v7", 1.6) + softLine("M34 12v8c0 4-2 5-3 6", 2.6),
};

const wagon = (y: number): string => wheel(11, y, 5) + wheel(36, y, 5);

/** Signs for what these units stand for. The units themselves are shown with pictures. */
export const UNIT_ICONS = {
  medic: place(shoulders + face + solid("M13 32C12 15 17 8 24 8S36 15 35 32L30 29C31 20 28 16 24 16S17 20 18 29Z"), 0, 2, 0.95)
    + hole("M29 25H45V46H25V39Z") + solid("M33 26h8v5c4 3 5 6 5 9c0 4-3 6-9 6s-9-2-9-6c0-3 1-6 5-9Z") + cut("M37 35v8M33 39h8", 2.4),
  catapult: wagon(40) + solid("M4 31H43V36H4Z") + line("M30 31L13 9", 4) + solid("M4 9C5 3 14 1 18 6L11 14C7 14 4 12 4 9Z") + softLine("M30 31V17L38 31", 3),
  trebuchet: softLine("M14 43L24 17L34 43M18 34H30", 3.2) + line("M7 31L41 7", 3.6) + solid("M3 28H13V39H3Z") + line("M41 7C46 12 45 17 42 21", 1.8) + disc(41, 24, 3.6) + solid("M8 42h32v4H8Z"),
  caravan: solid("M4 15C4 10 9 9 12 11L14 17C16 22 18 20 20 15C22 9 27 9 30 15C32 11 37 11 40 17L43 26V33H39L38 44H34L33 33H20L19 44H15L14 31C8 28 8 22 8 18L4 18Z") + hole("M21 14H31L33 24H19Z") + solid("M22.5 15.5H29.5L31 22.5H21Z") + softLine("M43 26l2 8", 2),
};
const workshop = (sign: string): string => house(4, 21, 26, 21) + hole(arch(12, 42, 9, 13)) + hole(box(21, 27, 5, 5)) + sign + ground;

export const BUILDING_ICONS: Record<BuildingKey, string> = {
  palisade: ["M5 45V14L10 6L15 14V45Z", "M19 45V12L24 4L29 12V45Z", "M33 45V14L38 6L43 14V45Z"].map(solid).join("") + soft("M2 20H46V24H2ZM2 34H46V38H2Z"),
  sandstone_wall: solid(battlement(3, 9, 42, 44, 4, 6)) + courses(3, 21, 42, 3, 8) + cut("M11 37v7M31 37v7", 1.6),
  reinforced_wall: soft("M3 24H45V45H3Z") + solid(battlement(3, 5, 42, 30, 4, 6)) + courses(3, 17, 42, 2, 7) + solid("M3 32H45V36H3ZM3 41H45V45H3Z") + [8, 18, 30, 40].map((x) => solid(box(x - 2, 30, 4, 15)) + holeDisc(x, 34, 1.1) + holeDisc(x, 43, 1.1)).join(""),
  stairs: solid("M4 45V37H13V29H22V21H31V13H45V45Z") + cut("M13 37H45M22 29H45M31 21H45", 1.8) + soft("M33 4H45V11H33Z"),
  gatehouse: solid(battlement(2, 7, 13, 45, 2, 4)) + solid(battlement(33, 7, 13, 45, 2, 4)) + solid(battlement(13, 14, 22, 30, 3, 4)) + solid(box(13, 24, 22, 21)) + hole(arch(24, 45, 15, 21)) + line("M20 45V30M24 45V28M28 45V30M17.5 36h13", 1.7) + hole(box(7, 19, 3, 7)) + hole(box(38, 19, 3, 7)),
  drawbridge: solid(battlement(3, 6, 15, 40, 3, 4)) + hole(arch(11, 40, 8, 17)) + line("M17 15L41 35", 2) + solid("M17 34L45 38V42L17 38Z") + cut("M26 35v5M35 36v5", 1.6) + softLine("M20 46c3-2 5-2 8 0s5 2 8 0s5-2 8 0", 2.2),
  watchtower: solid("M13 6L24 1L35 6V9H13Z") + softLine("M15 9V17M33 9V17", 2.6) + solid("M11 16H37V22H11Z") + line("M14 22L10 45M34 22L38 45", 3.2) + softLine("M13 30L36 39M35 30L12 39", 2.2) + line("M12 31.5H36", 2.4),
  square_tower: solid(battlement(9, 4, 30, 16, 4, 5)) + solid("M12 17H36V41H12Z") + solid("M9 41H39V46H9Z") + courses(12, 24, 24, 3, 7) + hole(arch(24, 36, 6, 11)),
  round_tower: solid(battlement(8, 4, 32, 15, 4, 5)) + solid("M11 15H37L34 21V39L38 46H10L14 39V21Z") + cut("M14 21C19 23.5 29 23.5 34 21M14 39C19 41.5 29 41.5 34 39", 1.7) + hole(arch(24, 35, 6, 11)),
  great_tower: solid(battlement(3, 16, 12, 46, 2, 4)) + solid(battlement(33, 16, 12, 46, 2, 4)) + solid(battlement(13, 8, 22, 46, 3, 4)) + line("M24 8V1", 1.8) + solid("M24 1L32 3.5L24 6Z") + hole(arch(24, 46, 9, 14)) + hole(box(22.5, 19, 3, 7)) + hole(box(7.5, 26, 3, 6)) + hole(box(37.5, 26, 3, 6)) + cut("M13 20V46M35 20V46", 1.4),
  trench: solid("M2 14H14L19 34H29L34 14H46V45H2Z") + softLine("M18 20L20 29M30 20L28 29", 2.2) + cut("M5 22l5 3M4 34l6 2M40 20l-3 5M44 33l-7 3", 1.8) + solid("M22 33L24 20L26 33Z"),
  barricade: line("M6 42L26 8M22 42L42 8", 4) + line("M26 42L6 8M42 42L22 8", 4) + softLine("M2 26H46", 4.4),
  arrow_platform: place(bow, 26, 11, 0.55) + place(arrow, 24, 11, 0.5, 90) + solid("M6 20H42V26H6Z") + cut("M15 20v6M24 20v6M33 20v6", 1.4) + line("M11 26V45M37 26V45", 3.4) + softLine("M11 28L37 43M37 28L11 43", 2.2),
  oil_station: solid("M7 14H41C41 25 36 31 24 31S7 25 7 14Z") + solid("M4 10H44V15H4Z") + cut("M13 20C14 24 17 26 20 27", 2) + flame(15, 39, 0.5) + flame(24, 38, 0.62) + flame(33, 39, 0.5) + line("M4 46V30M44 46V30", 2.4),
  siege_platform: solid(battlement(3, 26, 42, 46, 5, 4)) + courses(3, 35, 42, 2, 6) + place(line("M-14 -6C-8 0 -6 0 0 0M14 -6C8 0 6 0 0 0", 3) + line("M-14 -6L0 8L14 -6", 1.3) + place(arrow, 0, 2, 0.62), 24, 12),
  lumber_camp: place(axe, 30, 21, 0.98, 30) + log(10, 38) + softLine("M4 45H44", 2.4),
  stone_quarry: soft("M2 45L8 25L20 18L26 30L34 26L46 45Z") + solid("M2 45L8 31L17 27L22 45Z") + cut("M9 32l6 5", 1.6) + place(pickaxe, 32, 20, 0.95, 24),
  iron_mine: solid("M2 45C4 24 12 10 24 6C36 10 44 24 46 45Z") + hole(arch(24, 45, 20, 24)) + line("M15 45V29H33V45", 3) + solid("M18 37H30L28 44H20Z") + softDisc(21, 35, 2.5) + softDisc(26, 34.5, 2.8),
  warehouse: solid("M2 18L24 5L46 18V22H2Z") + solid("M5 22H43V45H5Z") + cut("M5 23H43", 1.7) + hole("M13 27H35V45H13Z") + solid("M15 35H23.3V45H15ZM24.7 35H33V45H24.7ZM20 28H28V33.8H20Z"),
  blacksmith: solid("M5 21H33C33 21 38 22 45 19C44 27 37 31 30 31L32 38H37V44H11V38H17L19 31C11 31 6 27 5 21Z") + place(hammer, 31, 11, 0.62, 62) + softLine("M10 14l-3-4M17 13l-1-6", 2.4),
  weapon_workshop: workshop(place(bow, 37, 24, 0.95) + place(arrow, 40, 24, 0.9)),
  armor_workshop: workshop(place(hole("M0 -16C6 -12.5 11 -12 14.5 -12C14.5 4 10 14 0 19C-10 14 -14.5 4 -14.5 -12C-11 -12 -6 -12.5 0 -16Z") + shield, 34, 26, 0.9)),
  trading_post: place(UNIT_ICONS.caravan, 12, 14, 0.66) + line("M8 46V4", 3) + solid("M8 5H30V14H8Z") + cut("M13 9.5H25", 1.8) + ground,
  market: solid("M5 6H43L47 19H1Z") + cut("M14.5 6L12 19M24 6V19M33.5 6L36 19", 1.8) + soft("M1 19a5.7 5 0 0 0 11.4 0a5.7 5 0 0 0 11.6 0a5.7 5 0 0 0 11.4 0a5.7 5 0 0 0 11.6 0Z") + line("M6 24V45M42 24V45", 2.8) + solid("M4 34H44V39H4Z") + disc(15, 31, 3.4) + disc(22, 31.5, 3) + disc(33, 30.5, 3.8),
  treasury: solid("M5 20C5 11 9 8 15 8H33C39 8 43 11 43 20Z") + solid("M5 22.5H43V42H5Z") + cut("M13 8V42M35 8V42", 1.8) + hole(box(19, 18, 10, 12)) + solid(box(20.5, 19.5, 7, 9)) + holeDisc(24, 23, 1.4) + cut("M24 23v3.5", 1.5),
  wheat_farm: ear(14, 20, 0.9) + ear(24, 18, 1) + ear(34, 20, 0.9) + soft("M2 36H46V40H2ZM2 42H46V46H2Z"),
  orchard: softLine("M24 46V26", 4.4) + solid("M24 4C33 3 39 9 38 15C44 18 43 29 35 30H13C5 29 4 18 10 15C9 9 15 3 24 4Z") + holeDisc(17, 15, 2.6) + holeDisc(28, 12, 2.6) + holeDisc(32, 22, 2.6) + holeDisc(20, 24, 2.6) + ground,
  livestock_farm: solid("M9 17C15 11 30 12 37 14C38 9 42 9 46 13L45 20L41 22C40 27 38 29 37 30V41H33V31H17V41H13V29C9 26 8 22 9 17Z") + cut("M17 17c2 3 5 2 6 0M25 21c2 3 5 2 6 0", 1.8) + softLine("M2 33H46M2 40H46M6 29V46M24 31V46M42 29V46", 2.2),
  hunting_lodge: solid("M24 46L16 35C15 28 19 25 24 25S33 28 32 35Z") + line("M20 26C12 24 8 17 9 6M10 15L4 11M14 21L16 11M28 26C36 24 40 17 39 6M38 15L44 11M34 21L32 11", 3) + holeDisc(20.5, 33, 1.5) + holeDisc(27.5, 33, 1.5),
  fishing_dock: place(GOOD_ICONS.fish, 11, 1, 0.72) + solid("M2 29H34V34H2Z") + cut("M10 29v5M18 29v5M26 29v5", 1.4) + line("M7 34V42M28 34V42", 3.2) + softLine("M2 45c4-3 7-3 11 0s7 3 11 0s7-3 11 0s7 2 10 0", 2.6),
  windmill: solid("M17 22H31L35 46H13Z") + hole(arch(24, 46, 8, 11)) + [45, 135, 225, 315].map((turn) => place(line("M0 0V-19", 2) + solid("M1 -19H8V-5H1Z") + cut("M1 -12H8", 1.2), 24, 17, 1, turn)).join("") + disc(24, 17, 3.2),
  bakery: solid("M4 45V28C4 15 13 8 24 8S44 15 44 28V45Z") + hole(arch(24, 45, 24, 23)) + solid("M14 39C14 33 18 31 24 31S34 33 34 39Z") + cut("M20 33l2 4M26 33l2 4", 1.5) + line("M36 12V3", 4) + solid("M12 41H36V45H12Z"),
  granary: solid("M6 20C8 9 15 4 24 4S40 9 42 20Z") + solid("M8 22.5H40V45H8Z") + hole(arch(24, 45, 12, 16)) + place(ear(0, 0, 0.55), 24, 37) + cut("M24 7v6", 1.6) + cut("M8 30h7M33 30h7M8 37h7M33 37h7", 1.5),
  irrigation_canal: soft("M2 6H16L13 46H2ZM32 6H46V46H35Z") + line("M20 8c3 3 5-3 8 0M19 17c4 3 6-3 10 0M18 26c4 4 8-4 12 0M17.5 35c5 4 8-4 13 0M17 44c5 4 9-4 14 0", 2.8) + cut("M3 16h9M3 30h8M37 16h8M37 30h8", 1.6),
  house: solid("M9 21H39V45H9Z") + solid("M6 17H42V22H6Z") + cut("M9 23.5H39", 1.4) + hole(arch(18, 45, 8, 14)) + hole(box(28, 29, 6, 6)) + soft("M24 8H35V17H24Z") + softLine("M12 17V10M17 17V10M11 10H19", 2),
  well: solid("M9 31H39V43C34 47 14 47 9 43Z") + `<ellipse cx="24" cy="31" rx="15" ry="4.5"/><ellipse class="h" cx="24" cy="31" rx="10.5" ry="2.4"/>` + softLine("M10 30V12M38 30V12", 3) + line("M7 12H41", 3.6) + line("M24 12V19", 1.8) + solid("M20 19H28L27 26H21Z") + cut("M9 37.5C17 41 31 41 39 37.5", 1.5),
  cistern: solid("M4 22C6 11 14 6 24 6S42 11 44 22Z") + cut("M14 21C14 15 18 9 24 7M34 21C34 15 30 9 24 7", 1.5) + solid("M4 24.5H44V45H4Z") + hole(arch(13, 41, 8, 12)) + hole(arch(24, 41, 8, 12)) + hole(arch(35, 41, 8, 12)) + line("M10 38.5h6M21 38.5h6M32 38.5h6", 2),
  aqueduct: solid("M1 10H47V20H1Z") + cut("M1 15H47", 1.6) + solid("M1 20H47V45H1Z") + hole(arch(12, 45, 14, 21)) + hole(arch(36, 45, 14, 21)) + softLine("M4 6c3-2 5 2 8 0s5 2 8 0s5 2 8 0s5 2 8 0s5 2 8 0", 2.2),
  garden: place(palm, 7, 0, 0.9) + soft("M4 40C8 33 14 35 16 40C19 36 25 36 27 40Z") + ground + disc(38, 37, 3) + line("M38 42V37", 2),
  hospital: house(6, 19, 36, 23) + solid("M16 17C16 10 20 7 24 5C28 7 32 10 32 17Z") + hole(arch(24, 42, 15, 19)) + solid("M22 27h4v4h4v4h-4v4h-4v-4h-4v-4h4Z") + ground,
  public_square: solid("M13 33H35V38H13Z") + solid("M7 38H41V44H7Z") + line("M24 33V18", 4) + solid("M14 19H34C34 24 30 26 24 26S14 24 14 19Z") + softLine("M24 16C22 8 14 7 11 13M24 16C26 8 34 7 37 13M24 15V7", 2.4) + cut("M12 41h24", 1.3),
  mosque: solid("M11 26C9 17 20 14 23 8C26 14 37 17 35 26Z") + crescent(23.5, 4.5, 3.4) + solid("M7 28H39V45H7Z") + hole(arch(23, 45, 10, 14)) + hole(arch(12.5, 42, 4, 8)) + hole(arch(33.5, 42, 4, 8)) + solid("M41 16H46V45H41Z") + solid("M40 12H47V16H40ZM41 12L43.5 5L46 12Z"),
  shrine: solid("M12 22C12 14 18 11 24 6C30 11 36 14 36 22Z") + line("M24 7V2", 2) + solid("M9 23H39V28H9Z") + solid("M12 28H16.5V42H12ZM31.5 28H36V42H31.5Z") + softLine("M24 29V33", 1.8) + flame(24, 38, 0.38) + solid("M6 42H42V46H6Z"),
  tavern: solid("M14 15H31L33 42C33 45 12 45 12 42Z") + cut("M13.5 24H31.5M13 35H32", 1.8) + solid("M13 9C15 3 30 3 32 9V13H13Z") + line("M32 19C42 17 43 34 33 34", 3.6),
  school: solid("M24 12C18 7 10 6 3 8V38C10 36 18 37 24 42C30 37 38 36 45 38V8C38 6 30 7 24 12Z") + cut("M24 12V41", 2) + cut("M9 15c4 0 7 1 10 2.5M9 22c4 0 7 1 10 2.5M9 29c4 0 7 1 10 2.5M39 15c-4 0-7 1-10 2.5M39 22c-4 0-7 1-10 2.5M39 29c-4 0-7 1-10 2.5", 1.7),
  monument: solid("M19 36L21 10L24 4L27 10L29 36Z") + cut("M22 16h4M21.5 22h5M21 28h6", 1.5) + solid("M13 36H35V41H13Z") + solid("M8 41H40V46H8Z") + softLine("M9 32V22M39 32V22M6 22h6M36 22h6", 2.4),
  embassy: house(7, 23, 34, 19) + hole(arch(24, 42, 10, 14)) + hole(box(12, 29, 5, 6)) + hole(box(31, 29, 5, 6)) + line("M15 21V3M33 21V3", 2.2) + solid("M15 4H4L7.5 8L4 12H15Z") + solid("M33 4H44L40.5 8L44 12H33Z") + ground,
  keep: solid(battlement(2, 17, 44, 46, 5, 4)) + solid(battlement(11, 9, 26, 24, 4, 4)) + solid("M17 9C17 4 22 4 24 1C26 4 31 4 31 9Z") + hole(arch(24, 46, 11, 16)) + hole(box(8, 28, 4, 7)) + hole(box(36, 28, 4, 7)) + hole(box(17, 17, 3, 6)) + hole(box(28, 17, 3, 6)) + cut("M11 24H37", 1.4),
  barracks: solid("M3 21L24 10L45 21V25H3Z") + solid("M6 25H42V42H6Z") + cut("M6 26H42", 1.5) + hole(arch(24, 42, 10, 13)) + place(sword, 13, 33, 0.38, 0) + ground + place(spear, 24, 7, 0.38, 58) + place(spear, 24, 7, 0.38, -58) + hole(box(11, 30, 4, 6)) + hole(box(33, 30, 4, 6)),
  archery_range: ring(21, 23, 18, 3) + ring(21, 23, 11, 2.6) + disc(21, 23, 5) + softLine("M11 39L7 46M31 39L35 46", 3) + place(arrow, 33, 13, 0.85, 228),
  stable: solid("M2 18L24 4L46 18V23H2Z") + solid("M5 23H43V45H5Z") + hole("M11 26H37V45H11Z") + place(horse(), 12, 24, 0.44) + softLine("M11 39H37", 2.6),
  armory: solid(battlement(4, 8, 40, 45, 5, 4)) + hole(arch(24, 45, 26, 30)) + place(shield, 24, 33, 0.72) + place(sword, 15, 34, 0.5, -24) + place(sword, 33, 34, 0.5, 24),
  training_grounds: line("M24 46V10", 4) + line("M8 21H40", 4) + solid("M16 18H32L30 36H18Z") + cut("M18 24h12M19 30h10", 1.7) + disc(24, 10, 6.5) + holeDisc(22, 9, 1) + holeDisc(26, 9, 1) + soft("M12 43H36V46H12Z"),
  command_headquarters: solid("M24 9L45 27V45H3V27Z") + cut("M24 11L16 45M24 11L32 45", 1.8) + hole("M24 24L30 45H18Z") + line("M24 9V2", 2) + solid("M24 1.5L35 4.5L24 8Z") + ground,
  military_academy: house(5, 24, 38, 18) + solid("M3 22L24 10L45 22Z") + cut("M14 28V42M34 28V42", 2.2) + hole(arch(24, 42, 9, 12)) + place(sword, 17, 8, 0.36, 50) + place(sword, 31, 8, 0.36, -50) + ground,
  siege_workshop: workshop(hole("M27 18H48V46H27Z") + place(UNIT_ICONS.catapult, 25, 20, 0.48)),
};
