import type { PersonalityKey } from "../../generated/data";

export type Ruler = PersonalityKey | "player";

interface Sitter {
  sky: [string, string];
  skin: string;
  shade: string;
  cloak: string;
  cloakDark: string;
  trim: string;
  /** Behind the head, in front of the wall. */
  back?: string;
  brow: string;
  eyes: string;
  beard?: string;
  front: string;
  lips?: string;
}

const OUTLINE = "#1C130C";
const ink = (d: string, width = 1.4, opacity = 1): string => `<path d="${d}" fill="none" stroke="${OUTLINE}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`;
const paint = (d: string, fill: string, extra = ""): string => `<path d="${d}" fill="${fill}" ${extra}/>`;
const inked = (d: string, fill: string, width = 1.4): string => `<path d="${d}" fill="${fill}" stroke="${OUTLINE}" stroke-width="${width}" stroke-linejoin="round"/>`;
/** Engraver's shading: parallel strokes that follow a form. */
const hatch = (from: [number, number], to: [number, number], step: [number, number], count: number, opacity = 0.35): string => {
  let d = "";
  for (let i = 0; i < count; i++) d += `M${from[0] + step[0] * i} ${from[1] + step[1] * i}L${to[0] + step[0] * i} ${to[1] + step[1] * i}`;
  return ink(d, 0.8, opacity);
};

const scarf = (main: string, dark: string, light: string): string =>
  inked("M33 76C27 36 44 20 64 20C86 20 99 38 93 78C96 96 100 108 104 118L84 126C90 104 88 84 84 66C80 52 74 46 62 46C50 46 43 54 41 68C38 86 40 102 46 120L22 122C28 106 34 94 33 76Z", main)
  + paint("M64 20C86 20 99 38 93 78C96 96 100 108 104 118L90 123C94 100 93 74 86 56C80 42 72 34 60 32C68 28 70 24 64 20Z", dark)
  + ink("M38 62C40 42 52 34 64 34C78 35 86 46 89 62M36 72C36 48 46 29 62 27M31 112C37 98 37 86 37 76M96 112C91 98 90 86 89 76", 1, 0.6)
  + `<path d="M40 52C44 38 54 31 64 30" fill="none" stroke="${light}" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>`;
const turban = (main: string, dark: string, light: string): string =>
  inked("M34 58C26 44 34 22 62 18C90 20 100 42 91 58C80 48 46 48 34 58Z", main)
  + paint("M62 18C90 20 100 42 91 58C88 54 84 52 78 51C84 42 80 28 62 18Z", dark)
  + ink("M36 52C48 36 70 30 90 38M34 44C46 30 62 24 82 27M44 52C56 42 76 40 92 48M52 22C48 32 42 40 35 46", 1, 0.65)
  + `<path d="M40 40C48 30 56 26 64 25" fill="none" stroke="${light}" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>`;
const jewel = (x: number, y: number, color: string): string => `<path d="M${x} ${y - 6}l5 6-5 7-5-7Z" fill="${color}" stroke="#F0CE85" stroke-width="1.6"/>`;

const SITTERS: Record<Ruler, Sitter> = {
  player: {
    sky: ["#6B5A34", "#241C12"], skin: "#B9794C", shade: "#874F30", cloak: "#8E2F2A", cloakDark: "#5A1C1B", trim: "#D9AA49", brow: "#22140C", eyes: "#3B2412", lips: "#8C3F33",
    front: scarf("#2C4A7C", "#1A2D52", "#6C90C8") + `<path d="M41 50C50 42 74 41 86 50" fill="none" stroke="#D9AA49" stroke-width="3"/>` + jewel(63, 46, "#3E8E8A"),
  },
  falcon: {
    sky: ["#8C5A2C", "#2A180E"], skin: "#A56A3E", shade: "#6E4024", cloak: "#C9A46A", cloakDark: "#85653A", trim: "#9F3030", brow: "#1A100A", eyes: "#6A4A16",
    beard: inked("M42 78C43 90 46 104 62 113C78 104 82 90 83 78C79 88 74 90 70 87C66 84 58 84 54 87C50 90 46 88 42 78Z", "#21140D"),
    front: turban("#D8CBB0", "#94866B", "#FFF6DF") + paint("M88 52C100 62 100 84 96 104L86 96C90 82 88 66 84 56Z", "#B6A88B", `stroke="${OUTLINE}" stroke-width="1.4"`)
      + paint("M70 22C74 8 84 2 96 4C88 8 84 16 82 26Z", "#8A5A2E", `stroke="${OUTLINE}" stroke-width="1.2"`) + ink("M76 20C80 12 86 7 92 5", 0.9) + jewel(68, 30, "#9F3030") + ink("M74 72L80 86", 1.6, 0.7),
  },
  architect: {
    sky: ["#4C5C60", "#172022"], skin: "#C08B5E", shade: "#8B5B3B", cloak: "#3E5A5C", cloakDark: "#243738", trim: "#D9AA49", brow: "#8D8676", eyes: "#34413C",
    beard: inked("M42 76C42 96 46 122 62 130C78 122 83 96 83 76C80 86 74 89 70 86C66 83 58 83 54 86C50 89 46 86 42 76Z", "#CFC8B8") + ink("M52 92C53 104 56 114 60 122M62 92V126M72 92C71 104 68 114 65 122M47 88C48 98 50 106 53 112M78 88C77 98 75 106 72 112", 0.9, 0.55),
    front: turban("#EDE3CB", "#A59A80", "#FFFFFF") + `<path d="M45 73a8 7 0 1 0 16 0a8 7 0 1 0 -16 0M65 73a8 7 0 1 0 16 0a8 7 0 1 0 -16 0M61 72h4" fill="none" stroke="#D9AA49" stroke-width="1.8"/>`,
  },
  merchant: {
    sky: ["#6A4A6A", "#22162A"], skin: "#B87B4A", shade: "#80502E", cloak: "#6E3F7C", cloakDark: "#432450", trim: "#F0CE85", brow: "#2A1A10", eyes: "#3A2614",
    beard: inked("M44 84C47 98 52 107 62 108C72 107 78 98 81 84C77 92 72 93 68 90C64 88 60 88 56 90C52 93 48 92 44 84Z", "#3B2416") + ink("M50 86C44 84 42 88 38 86M74 86C80 84 82 88 86 86", 2.4),
    front: turban("#B98A2E", "#7C5A1C", "#F8DE96") + jewel(63, 34, "#9F3030") + `<path d="M50 52C56 49 70 49 77 52" fill="none" stroke="#F3E8CC" stroke-width="2.4" stroke-dasharray=".1 4" stroke-linecap="round"/>` + `<circle cx="41" cy="92" r="3" fill="#F0CE85" stroke="${OUTLINE}"/>`,
  },
  scorpion: {
    sky: ["#5A4238", "#160E0C"], skin: "#95603C", shade: "#5E3620", cloak: "#2A2A2C", cloakDark: "#151517", trim: "#9C7A3C", brow: "#120B07", eyes: "#7E8C3C",
    front: inked("M32 78C26 34 44 18 64 18C86 18 100 36 94 80C98 100 102 110 106 120H20C26 110 32 96 32 78ZM43 62C42 70 43 76 45 82C56 78 70 78 80 82C82 76 83 70 82 62C74 52 52 52 43 62Z", "#3A3634", 1.4).replace("<path", '<path fill-rule="evenodd"')
      + paint("M64 18C86 18 100 36 94 80C98 100 102 110 106 120H78C88 96 92 60 64 18Z", "#1F1C1B", 'opacity=".8"').replace("M64 18", "M70 19") + ink("M38 58C40 40 52 30 64 30C76 30 86 40 88 58M40 92C52 86 72 86 86 92M38 102C52 96 74 96 90 102M36 112C52 106 76 106 94 112", 1, 0.8)
      + `<path d="M64 24c6 0 8 4 5 7s-8 2-8 6 6 5 8 9" fill="none" stroke="#C99B4A" stroke-width="2.2" stroke-linecap="round"/>`,
  },
  iron_regent: {
    sky: ["#4A4F55", "#15171A"], skin: "#C39270", shade: "#8A5E45", cloak: "#4B5157", cloakDark: "#2B2F34", trim: "#B5832F", brow: "#3C342E", eyes: "#44525E",
    beard: inked("M43 80C44 94 50 106 62 108C75 106 81 94 82 80C78 86 74 88 70 86C66 84 58 84 54 86C50 88 46 86 43 80Z", "#5B5048"),
    back: inked("M24 128C26 104 34 96 44 94H82C92 96 100 104 102 128Z", "#6A7178") + ink("M30 118C48 108 78 108 96 118M34 108C50 99 76 99 92 108", 1.2, 0.8),
    front: inked("M36 82V50C38 30 50 22 62 20C76 22 88 30 89 50V82L80 74V60H44V74Z", "#8A9197") + paint("M62 20C76 22 88 30 89 50V82L80 74V60H70C76 46 72 32 62 20Z", "#555C63") + inked("M58 54H67L65 84H60Z", "#A3AAB0") + ink("M40 52H85M62 22V52", 1.2)
      + inked("M36 48L34 26L46 36L54 18L62 32L71 18L79 36L91 26L89 48C76 42 50 42 36 48Z", "#C4934D") + paint("M62 32L71 18L79 36L91 26L89 48C82 45 72 43.5 62 43.5Z", "#8A6028") + `<circle cx="62" cy="39" r="2.6" fill="#9F3030"/><circle cx="48" cy="41" r="2" fill="#F0CE85"/><circle cx="77" cy="41" r="2" fill="#F0CE85"/>`,
  },
  sand_queen: {
    sky: ["#A06A34", "#301A10"], skin: "#8E5A38", shade: "#5E3721", cloak: "#C26A2C", cloakDark: "#7C3E18", trim: "#F0CE85", brow: "#140B06", eyes: "#4A2F12", lips: "#7C2E2A",
    back: inked("M34 60C28 92 30 116 38 128H88C96 116 98 92 92 60Z", "#1E130E") + ink("M36 76C36 96 38 112 42 124M90 76C90 96 88 112 84 124M40 70C39 92 42 110 46 122M86 70C87 92 84 110 80 122", 1, 0.9).replace(OUTLINE, "#5C3A26"),
    front: inked("M36 64C32 36 46 22 63 22C80 22 94 36 90 64C86 52 78 46 63 46C48 46 40 52 36 64Z", "#1E130E")
      + `<path d="M39 52C48 43 78 43 87 52" fill="none" stroke="#F0CE85" stroke-width="4"/>` + inked("M63 44L55 30L63 14L71 30Z", "#D9AA49") + `<circle cx="63" cy="31" r="3.4" fill="#2E8C8C"/>` + inked("M50 43L45 32L54 36ZM76 43L81 32L72 36Z", "#D9AA49", 1)
      + `<path d="M40 80v10M85 80v10" stroke="#F0CE85" stroke-width="2"/><circle cx="40" cy="93" r="3.4" fill="#D9AA49"/><circle cx="85" cy="93" r="3.4" fill="#D9AA49"/>`,
  },
  raiders: {
    sky: ["#7A3A22", "#1C0E0A"], skin: "#8A5836", shade: "#573421", cloak: "#3A3430", cloakDark: "#201C1A", trim: "#8C7F6A", brow: "#0F0905", eyes: "#6B3A12",
    front: turban("#6E2F22", "#431A14", "#A85840") + inked("M40 74C50 79 74 79 84 74C86 92 82 108 74 120L62 132L50 120C42 108 38 92 40 74Z", "#54241B") + ink("M44 82C56 88 70 88 81 81M45 92C56 99 70 99 79 91M49 104C58 110 68 110 75 103", 1, 0.6)
      + ink("M72 62L82 72", 1.6, 0.7),
  },
};

const FACE = "M42 66C41 50 50 42 62 42C75 42 84 50 83 66C83 84 76 98 69 103C65 106 60 106 56 103C48 98 42 84 42 66Z";

/** A framed half-length portrait in the manner of a hand-coloured woodcut. Returns the content of a 124 x 160 SVG. */
export function portrait(ruler: Ruler, id: string): string {
  const s = SITTERS[ruler];
  const masked = ruler === "scorpion" || ruler === "raiders";
  return `<defs><radialGradient id="${id}-sky" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="${s.sky[0]}"/><stop offset="1" stop-color="${s.sky[1]}"/></radialGradient><clipPath id="${id}-face"><path d="${FACE}"/></clipPath></defs>`
    + `<rect width="124" height="160" fill="url(#${id}-sky)"/>`
    + `<path d="M8 160V58C8 26 34 12 62 4C90 12 116 26 116 58V160" fill="none" stroke="#F0CE85" stroke-opacity=".16" stroke-width="2"/>`
    + `<path d="M14 160V60C14 32 36 18 62 11C88 18 110 32 110 60V160" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="2"/>`
    + hatch([2, 20], [26, 4], [0, 9], 16, 0.18) + hatch([100, 8], [124, 22], [0, 9], 16, 0.28)
    + (s.back ?? "")
    + inked("M50 94H76V120L63 130L50 120Z", s.shade)
    + inked("M0 160C2 132 18 120 46 113C52 124 74 124 80 113C106 120 122 132 124 160Z", s.cloak)
    + paint("M80 113C106 120 122 132 124 160H78C88 144 88 128 80 113Z", s.cloakDark)
    + ink("M14 160C15 146 20 136 30 126M30 160C31 146 36 134 46 124M108 160C107 148 103 138 95 128M92 160C93 148 90 136 82 124M54 160C52 148 50 138 50 128M72 160C74 148 76 138 76 128", 1.1, 0.55)
    + `<path d="M46 113C50 128 56 138 62 146C70 138 76 128 80 113" fill="none" stroke="${s.trim}" stroke-width="4"/>` + ink("M46 113C50 128 56 138 62 146C70 138 76 128 80 113", 0.8, 0.6)
    + `<circle cx="62" cy="146" r="6.5" fill="${s.trim}" stroke="${OUTLINE}" stroke-width="1.4"/><circle cx="62" cy="146" r="3" fill="${s.cloakDark}"/>`
    + inked(FACE, s.skin)
    + `<g clip-path="url(#${id}-face)">${paint("M66 40C74 56 69 64 71 74C73 84 68 92 66 108H90V40Z", s.shade, 'opacity=".72"')}${paint("M40 76C46 82 50 90 53 106H40Z", s.shade, 'opacity=".5"')}${hatch([70, 60], [84, 54], [-0.3, 4], 12, 0.3)}</g>`
    + ink("M61 68C60 75 57 80 56.5 84C58 87 63 87.5 66 85", 1.3, 0.8) + paint("M61.5 68C63 76 64 80 66 84C64 86 61 85 60 82Z", s.shade, 'opacity=".8"')
    + paint("M46 72C49 67.5 56 67.5 59 72.5C55 75.5 49 75.5 46 72ZM67 72.5C70 67.5 77 67.5 80 72C77 75.5 71 75.5 67 72.5Z", "#EFE0C4") + `<circle cx="53" cy="71.7" r="2.9" fill="${s.eyes}"/><circle cx="73.5" cy="71.7" r="2.9" fill="${s.eyes}"/><circle cx="52.3" cy="70.9" r=".8" fill="#fff"/><circle cx="72.8" cy="70.9" r=".8" fill="#fff"/>`
    + ink("M45 72C49 66.8 56 67 59.5 72.5M66.5 72.5C70 67 77 66.8 81 72", 1.9) + ink("M48 77C51 78.5 55 78.5 57 77M69 77C72 78.5 76 78.5 78 77", 0.8, 0.5)
    + `<path d="M44 64.5C48 60 55 60.5 59.5 64M67 64C71 60.5 78 60 82 64.5" fill="none" stroke="${s.brow}" stroke-width="2.8" stroke-linecap="round"/>`
    + (masked ? "" : s.beard ?? "")
    + (masked ? "" : `<path d="M54.5 92.5C58 90 60 91 62 91.5C64 91 67 90 70 92.5C66 96.5 58 96.5 54.5 92.5Z" fill="${s.lips ?? "#8A4A3A"}"/>` + ink("M54 92.5C58 93.5 66 93.5 70.5 92.5", 1.1))
    + s.front
    + `<path d="M0 0H124V160H0Z" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="5"/>`;
}
