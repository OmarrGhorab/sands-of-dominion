import { MapKind } from "../../generated/interface";

/** A small painted sketch of what each kind of map looks like. Real maps come from the seed. */
const dune = (x: number, y: number, w: number): string => `<path d="M${x} ${y}q${w / 2} ${-w / 3.4} ${w} 0" fill="none" stroke="#9C7440" stroke-width="1.6" stroke-linecap="round"/>`;
const tree = (x: number, y: number, r = 4): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="#54713A"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${r * 0.45}" fill="#7C9A52"/>`;
const peak = (x: number, y: number, s: number): string => `<path d="M${x} ${y}L${x + s} ${y - s * 1.3}L${x + s * 2} ${y}Z" fill="#8C745A"/><path d="M${x + s} ${y - s * 1.3}L${x + s * 2} ${y}H${x + s * 1.15}Z" fill="#5F4C3A"/>`;
const keep = (x: number, y: number): string => `<path d="M${x - 7} ${y + 6}v-13h3v3h2.500v-3h3v3h2.500v-3h3v13Z" fill="#29231A" stroke="#F0CE85" stroke-width="1"/>`;
const WATER = "#3A8C9E";
const GREEN = "#8E9C55";

const SCENES: Record<number, string> = {
  [MapKind.oasis]: `<ellipse cx="60" cy="60" rx="38" ry="32" fill="${GREEN}"/><ellipse cx="60" cy="61" rx="21" ry="16" fill="${WATER}"/>${[[30, 48], [36, 78], [84, 80], [90, 50], [60, 34], [48, 88], [74, 38]].map(([x, y]) => tree(x!, y!)).join("")}${dune(8, 24, 22)}${dune(88, 106, 24)}${dune(10, 104, 20)}${keep(22, 26)}${keep(98, 96)}`,
  [MapKind.riverValley]: `<path d="M34 0C30 34 84 44 74 74S52 104 62 120H92C86 100 112 92 106 62S60 34 66 0Z" fill="${GREEN}"/><path d="M44 0C40 36 92 46 83 74S62 104 70 120H82C78 102 100 92 96 64S52 36 56 0Z" fill="${WATER}"/>${tree(32, 24)}${tree(64, 78)}${tree(106, 40)}${dune(6, 60, 24)}${dune(92, 20, 20)}${keep(22, 92)}${keep(98, 24)}`,
  [MapKind.desert]: `${dune(8, 28, 30)}${dune(50, 20, 26)}${dune(86, 36, 26)}${dune(20, 56, 28)}${dune(62, 62, 32)}${dune(8, 86, 26)}${dune(44, 96, 34)}${dune(90, 90, 22)}${tree(52, 42, 3.5)}${tree(58, 45, 3)}<path d="M84 70l6 -5 7 3 2 6 -9 3Z" fill="#8C745A"/>${keep(24, 72)}${keep(96, 56)}`,
  [MapKind.mountainPass]: `${peak(0, 40, 17)}${peak(20, 30, 14)}${peak(78, 34, 18)}${peak(66, 26, 12)}${peak(0, 112, 18)}${peak(28, 118, 14)}${peak(82, 110, 17)}${peak(64, 118, 13)}<path d="M0 74C30 62 50 74 70 64S104 62 120 66" fill="none" stroke="#E3C48B" stroke-width="9" opacity=".8"/>${keep(16, 64)}${keep(104, 62)}`,
  [MapKind.coast]: `<path d="M0 84C26 70 40 92 66 78S104 66 120 74V120H0Z" fill="${WATER}"/><path d="M0 84C26 70 40 92 66 78S104 66 120 74" fill="none" stroke="#F0D9A4" stroke-width="5"/><path d="M14 104q6 -4 12 0t12 0M68 102q6 -4 12 0t12 0" stroke="#9FD0D4" stroke-width="2" fill="none"/>${tree(26, 64)}${tree(92, 56)}${tree(56, 62)}${dune(14, 24, 26)}${dune(70, 28, 30)}${keep(28, 42)}${keep(92, 38)}`,
  [MapKind.plains]: `<path d="M0 20C40 8 80 30 120 16V104C80 118 36 96 0 108Z" fill="${GREEN}"/>${[[20, 44], [26, 48], [66, 30], [72, 34], [98, 66], [50, 86], [56, 90], [84, 92]].map(([x, y]) => tree(x!, y!)).join("")}<path d="M36 62h20v12H36ZM72 54h16v12H72Z" fill="#C8A94E"/><path d="M36 66h20M36 70h20M72 58h16M72 62h16" stroke="#947A30"/>${keep(24, 84)}${keep(98, 36)}`,
  [MapKind.forest]: `<path d="M0 0H120V120H0Z" fill="${GREEN}"/><ellipse cx="66" cy="44" rx="20" ry="11" fill="${WATER}"/><ellipse cx="40" cy="92" rx="14" ry="8" fill="${WATER}"/>${[[10, 14], [20, 10], [32, 18], [46, 12], [14, 28], [70, 16], [84, 24], [104, 14], [110, 30], [94, 48], [108, 56], [36, 56], [48, 66], [60, 72], [72, 66], [10, 60], [16, 72], [62, 96], [74, 104], [88, 84], [104, 78], [110, 92], [18, 106]].map(([x, y]) => tree(x!, y!, 5)).join("")}${keep(24, 42)}${keep(94, 106)}`,
  [MapKind.ruins]: `<path d="M34 22H88V98H34Z" fill="#B99A68"/><path d="M34 48H88M34 72H88M52 22V98M70 22V98" stroke="#E3C48B" stroke-width="4"/><path d="M38 44v-16h8M56 28h10v7M74 42h10v-12M38 54v12h9M58 66h8v-10M84 56v11h-8M40 92v-14M48 78v8M56 92h10v-9M76 78h8v14" fill="none" stroke="#6E5740" stroke-width="3"/>${dune(4, 30, 22)}${dune(94, 58, 20)}${dune(6, 84, 20)}${tree(62, 60, 3)}${keep(16, 54)}${keep(104, 92)}`,
};

export function mapScene(kind: number): string {
  return `<rect width="120" height="120" fill="#D2AC6C"/>${SCENES[kind] ?? ""}<path d="M0 0H120V120H0Z" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="4"/>`;
}
