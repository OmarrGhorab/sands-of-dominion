import { arch, battlement, hole, softLine, solid } from "../icons/parts";

/** The evening view behind the menus: a fortress on a ridge, dunes, palms and a caravan. Drawn, not photographed. */
const block = (x: number, top: number, width: number, bottom: number, teeth: number, tooth = 9): string => battlement(x, top, width, bottom, teeth, tooth);
const light = (x: number, y: number, w = 7, h = 16): string => arch(x, y + h, w, h);

function palm(x: number, y: number, scale: number, fill: string): string {
  const frond = "M0 0C-14 -30 -46 -40 -78 -22C-50 -24 -28 -12 0 0Z";
  return `<g transform="translate(${x} ${y}) scale(${scale})" fill="${fill}"><path d="M-7 190C-12 120 -4 60 -3 0L5 0C6 60 2 120 9 190Z"/>${[-8, 24, 62, 104, 150, 196, 232].map((turn) => `<path d="${frond}" transform="rotate(${turn + 12})"/>`).join("")}<circle cx="-5" cy="6" r="6"/><circle cx="7" cy="8" r="5"/></g>`;
}
const CAMEL = solid("M4 15C4 10 9 9 12 11L14 17C16 22 18 20 20 15C22 9 27 9 30 15C32 11 37 11 40 17L43 26V33H39L38 44H34L33 33H20L19 44H15L14 31C8 28 8 22 8 18L4 18Z") + hole("M21 14H31L33 24H19Z") + solid("M22.5 15.5H29.5L31 22.5H21Z") + softLine("M43 26l2 8", 2);
const camel = (x: number, y: number, scale: number): string => `<g transform="translate(${x} ${y}) scale(${scale})">${CAMEL}</g>`;
function hatches(x: number, y: number, count: number, dx: number, dy: number, length: number, slope: number): string {
  let d = "";
  for (let i = 0; i < count; i++) d += `M${x + i * dx} ${y + i * dy}q${length / 2} ${slope} ${length} ${slope * 1.6}`;
  return d;
}

export const BACKDROP = `
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B2A33"/><stop offset=".3" stop-color="#6B4A3C"/><stop offset=".56" stop-color="#C67B3C"/><stop offset=".72" stop-color="#F0B45E"/></linearGradient>
  <radialGradient id="glow"><stop offset="0" stop-color="#FFE9B0"/><stop offset=".22" stop-color="#FFD27A" stop-opacity=".75"/><stop offset="1" stop-color="#F0A24A" stop-opacity="0"/></radialGradient>
  <linearGradient id="stone" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9A6D43"/><stop offset=".55" stop-color="#7A5232"/><stop offset="1" stop-color="#4E3320"/></linearGradient>
  <linearGradient id="dune1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C98B4C"/><stop offset="1" stop-color="#8A5630"/></linearGradient>
  <linearGradient id="dune2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9B6237"/><stop offset="1" stop-color="#4F301C"/></linearGradient>
  <linearGradient id="dune3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A2E1C"/><stop offset="1" stop-color="#171510"/></linearGradient>
</defs>
<rect width="1920" height="1080" fill="url(#sky)"/>
<circle class="sod-sun" cx="1130" cy="600" r="430" fill="url(#glow)"/><circle cx="1130" cy="600" r="78" fill="#FFE7AE"/>
<path d="M0 250q240 -26 520 6t620 -12t780 20v8q-420 -16 -760 -2t-640 2t-520 -10ZM300 350q300 -18 640 4t700 -6v6q-340 20 -700 8t-640 -6Z" fill="#F3C98A" opacity=".16"/>
<path d="M1420 300q12 -12 24 0q12 -12 24 0M1480 340q9 -9 18 0q9 -9 18 0M1370 350q9 -9 18 0q9 -9 18 0" fill="none" stroke="#2A1C14" stroke-width="3" stroke-linecap="round"/>
<path d="M0 690C220 610 420 660 640 640S1100 600 1330 640S1700 600 1920 650V1080H0Z" fill="#A56B3B"/>
<g fill="url(#stone)" stroke="#2E1D12" stroke-width="2.5" stroke-linejoin="round">
  <path d="${block(1010, 560, 700, 760, 24)}"/>
  <path d="${block(1180, 430, 360, 700, 10)}"/>
  <path d="${block(1250, 330, 220, 560, 7)}"/>
  <path d="M1300 330C1292 280 1348 268 1360 232C1372 268 1428 280 1420 330Z" fill="#4C7A86"/>
  <path d="${block(1140, 380, 84, 720, 4)}"/><path d="${block(1496, 372, 88, 720, 4)}"/>
  <path d="${block(980, 480, 84, 790, 4)}"/><path d="${block(1660, 470, 90, 790, 4)}"/>
  <path d="${block(1290, 590, 62, 800, 3)}"/><path d="${block(1390, 590, 62, 800, 3)}"/><path d="${block(1346, 620, 50, 800, 3, 7)}"/>
  <path d="${arch(1371, 800, 38, 104)}" fill="#1C120B"/>
</g>
<g fill="none" stroke="#2E1D12" stroke-width="1.6" opacity=".45"><path d="M1196 480h320M1196 520h100M1440 520h90M1030 620h240M1470 620h180M1030 660h240M1470 660h180M1266 400h180M1266 440h180M1160 470h44M1160 540h44M1512 460h60M1512 530h60M1000 560h46M1000 640h46M1676 560h60M1676 640h60M1310 660h28M1406 660h28"/></g>
<g fill="#FFD684">${[[1290, 378], [1360, 372], [1430, 378], [1182, 430], [1540, 424], [1240, 486], [1330, 480], [1400, 480], [1480, 486], [1022, 524], [1704, 516], [1321, 630], [1421, 630]].map(([x, y]) => `<path d="${light(x!, y!)}"/>`).join("")}</g>
<g stroke="#2E1D12" stroke-width="3"><path d="M1360 232V176M1182 380V320M1540 372V312M1022 480V428M1705 470V418"/></g>
<g fill="#9F3030" stroke="#2E1D12" stroke-width="1.5"><path d="M1361 178q24 -10 46 2t40 -2v26q-22 10 -42 0t-44 2Z"/><path d="M1183 322q16 -7 30 1t26 -1v18q-14 7 -28 0t-28 1ZM1541 314q16 -7 30 1t26 -1v18q-14 7 -28 0t-28 1ZM1023 430q14 -6 26 1t22 -1v16q-12 6 -24 0t-24 1ZM1706 420q14 -6 26 1t22 -1v16q-12 6 -24 0t-24 1Z"/></g>
<path d="M0 800C260 690 520 770 800 752S1260 790 1500 764S1780 720 1920 756V1080H0Z" fill="url(#dune1)"/>
<path d="${hatches(840, 776, 26, 38, 1.1, 60, 9)}${hatches(120, 770, 15, 40, 0.5, 56, 7)}" fill="none" stroke="#6B4022" stroke-width="2" opacity=".4"/>
<path d="M1362 800C1340 850 1250 880 1180 930S1010 1010 980 1080H1240C1240 1010 1330 950 1374 900S1400 840 1384 800Z" fill="#DDA362" opacity=".55"/>
${palm(1745, 620, 1.1, "#33301C")}${palm(1832, 660, 0.85, "#2A2717")}${palm(905, 660, 0.72, "#3A351F")}${palm(850, 690, 0.55, "#3F3822")}
<path d="M0 900C300 800 560 930 860 880S1420 860 1920 900V1080H0Z" fill="url(#dune2)"/>
<g fill="#24170F" color="#24170F" style="--sod-icon-cut:#7A4B2A" class="sod-art">${camel(1290, 812, 1.5)}${camel(1380, 820, 1.35)}${camel(1462, 822, 1.45)}${camel(1548, 832, 1.25)}</g>
<path d="${hatches(60, 898, 22, 62, 1.4, 90, 13)}" fill="none" stroke="#2E1B10" stroke-width="2.4" opacity=".35"/>
<path d="M0 1000C340 920 700 1010 1040 980S1600 950 1920 1000V1080H0Z" fill="url(#dune3)"/>
${palm(1700, 850, 1.5, "#18120C")}`;
