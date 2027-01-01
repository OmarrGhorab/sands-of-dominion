import type { BannerKey, TierKey } from "../../generated/progression";
import { engraved, shade, type Device } from "./heraldry";

/** What players earn: the medals of the ranks and the banners they ride under. Each differs in device and shape of its
 * pattern as well as in colour. */
interface Medal { metal: string; field: string; device: Device; /** Points of the star behind the disc, 0 for a plain rim. */ points: number }

const MEDALS: Record<TierKey, Medal> = {
  bronze: { metal: "#B0743E", field: "#4A2C18", device: "gate", points: 0 },
  silver: { metal: "#C3C7C9", field: "#3A4248", device: "horse", points: 0 },
  gold: { metal: "#E2B04A", field: "#5A3A12", device: "sabres", points: 8 },
  emerald: { metal: "#DDBB66", field: "#17573D", device: "palm", points: 8 },
  emir: { metal: "#F0CE85", field: "#7A1F2B", device: "falcon", points: 12 },
  sultan: { metal: "#FFE3A0", field: "#33205A", device: "iron_regent", points: 16 },
};

const at = (angle: number, radius: number): string => `${(60 + Math.sin(angle) * radius).toFixed(1)} ${(60 - Math.cos(angle) * radius).toFixed(1)}`;

/** Returns the content of a 120 x 140 SVG. Division 3 has one stone below the disc and division 1 has three. */
export function medal(tier: TierKey, division: number): string {
  const { metal, field, device, points } = MEDALS[tier];
  const dark = shade(metal, -0.45);
  const star = Array.from({ length: points * 2 }, (_, i) => at((i * Math.PI) / points, i % 2 ? 47 : 58)).join("L");
  const stones = division ? 4 - division : 0;
  const stone = (i: number): string => { const x = 60 + (i - (stones - 1) / 2) * 24; return `<path d="M${x} 114l9 11-9 11-9-11Z" fill="${metal}" stroke="${dark}" stroke-width="2"/><path d="M${x} 114l9 11h-9Z" fill="#fff" opacity=".35"/>`; };
  return (points ? `<path d="M${star}Z" fill="${metal}" stroke="${dark}" stroke-width="2" stroke-linejoin="round"/>` : "")
    + `<circle cx="60" cy="60" r="${points ? 46 : 54}" fill="${metal}" stroke="${dark}" stroke-width="2"/><circle cx="60" cy="60" r="${points ? 40 : 46}" fill="${field}" stroke="${dark}" stroke-width="2"/>`
    + `<path d="M60 ${points ? 20 : 14}A${points ? 40 : 46} ${points ? 40 : 46} 0 0 0 ${points ? 20 : 14} 60" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="3" stroke-linecap="round"/>`
    + engraved(device, metal, field, points ? "translate(32 32) scale(.56)" : "translate(27 27) scale(.66)")
    + Array.from({ length: stones }, (_, i) => stone(i)).join("");
}

interface Cloth { field: string; second: string; metal: string; device: Device; pattern: keyof typeof PATTERNS }

const repeat = (count: number, draw: (i: number) => string): string => Array.from({ length: count }, (_, i) => draw(i)).join("");
/** Drawn in the second colour over a cloth of 100 x 150. */
const PATTERNS = {
  plain: "",
  hem: `<path d="M8 0V150M92 0V150M0 8H100" fill="none" stroke="currentColor" stroke-width="7"/>`,
  bend: `<path d="M0 0H34L100 96V150H92L0 30Z"/>`,
  stripes: repeat(5, (i) => `<path d="M0 ${i * 32}H100V${i * 32 + 14}H0Z"/>`),
  chevrons: repeat(4, (i) => `<path d="M0 ${i * 44 - 4}L50 ${i * 44 + 30}L100 ${i * 44 - 4}V${i * 44 + 14}L50 ${i * 44 + 48}L0 ${i * 44 + 14}Z"/>`),
  checks: repeat(24, (i) => `<path d="M${(i % 4) * 25} ${Math.floor(i / 4) * 25}h25v25h-25Z"${(i + Math.floor(i / 4)) % 2 ? "" : ` opacity="0"`}/>`),
  lozenges: repeat(24, (i) => `<path d="M${(i % 4) * 25 + 12.5} ${Math.floor(i / 4) * 27}l8 13-8 13-8-13Z"/>`),
  rays: repeat(12, (i) => { const edge = (turn: number): string => `${(50 + Math.sin(turn) * 160).toFixed(0)} ${(64 - Math.cos(turn) * 160).toFixed(0)}`; return `<path d="M50 64L${edge((i * Math.PI) / 6)}L${edge(((i + 0.5) * Math.PI) / 6)}Z"/>`; }),
  gyrons: `<path d="M0 0H50V64L0 20ZM100 0V64H50ZM50 64L100 108V150H50ZM0 64H50L0 150Z"/>`,
} as const;

const CLOTHS: Record<BannerKey, Cloth> = {
  sand: { field: "#B98F55", second: "#A67C43", metal: "#3A2614", device: "sun", pattern: "hem" },
  cedar: { field: "#4E3222", second: "#3C2518", metal: "#E0B866", device: "palm", pattern: "bend" },
  lapis: { field: "#2A548C", second: "#1F4070", metal: "#E9DFC4", device: "star", pattern: "hem" },
  caravan: { field: "#9F3030", second: "#C98A2B", metal: "#FFF0CC", device: "horse", pattern: "stripes" },
  oasis: { field: "#1F6F70", second: "#2F8C84", metal: "#F2E3B8", device: "well", pattern: "chevrons" },
  falcon: { field: "#4D2F66", second: "#6B4389", metal: "#F0CE85", device: "falcon", pattern: "bend" },
  citadel: { field: "#3F464C", second: "#566068", metal: "#E6D8B4", device: "gate", pattern: "checks" },
  dynasty: { field: "#1D1612", second: "#6E4E22", metal: "#FFD98A", device: "iron_regent", pattern: "lozenges" },
  crescent: { field: "#22503C", second: "#2F6B50", metal: "#F3E8CC", device: "crescent", pattern: "gyrons" },
  calendar: { field: "#27365E", second: "#37497C", metal: "#F0CE85", device: "lantern", pattern: "rays" },
  golden: { field: "#C4882A", second: "#DDA845", metal: "#3A1E0C", device: "sabres", pattern: "rays" },
  emerald: { field: "#146044", second: "#1F7E59", metal: "#F6E0A0", device: "scorpion", pattern: "lozenges" },
  emir: { field: "#74192A", second: "#94293A", metal: "#FFE0A0", device: "sand_queen", pattern: "gyrons" },
  sultan: { field: "#2C1A52", second: "#B5832F", metal: "#FFEFC4", device: "star", pattern: "rays" },
};

/** A swallow-tailed cloth on its pole. Returns the content of a 120 x 176 SVG; `id` must be unique in the page. */
export function cloth(banner: BannerKey, id: string): string {
  const { field, second, metal, device, pattern } = CLOTHS[banner];
  const shape = "M0 0H100V150L50 128L0 150Z";
  return `<defs><clipPath id="${id}"><path d="${shape}"/></clipPath></defs>`
    + `<g transform="translate(10 14)"><g clip-path="url(#${id})"><path d="${shape}" fill="${field}"/><g fill="${second}" color="${second}">${PATTERNS[pattern]}</g>`
    + `<circle cx="50" cy="64" r="37" fill="${field}" stroke="${metal}" stroke-width="2.5"/>${engraved(device, metal, field, "translate(21 35) scale(.58)")}`
    + `<path d="M30 0V150M66 0V150" stroke="#000" stroke-opacity=".13" stroke-width="9"/><path d="M12 0V150M48 0V150M84 0V150" stroke="#fff" stroke-opacity=".07" stroke-width="9"/></g>`
    + `<path d="${shape}" fill="none" stroke="${metal}" stroke-width="2.5" stroke-linejoin="round"/></g>`
    + `<path d="M4 12H116" stroke="#3A2614" stroke-width="9" stroke-linecap="round"/><path d="M4 11H116" stroke="#8A6028" stroke-width="5" stroke-linecap="round"/><circle cx="5" cy="12" r="5" fill="#D9AA49"/><circle cx="115" cy="12" r="5" fill="#D9AA49"/>`;
}
