// Checks the exported models against the data: every building and unit has one, inside its footprint and triangle
// budget, with known materials and pivots. Usage: node check_models.mjs [--list]
import { readFileSync, readdirSync } from "node:fs";
import { readGlb } from "./glb.mjs";

const root = new URL("../../", import.meta.url), dir = new URL("client/public/models/", root);
const json = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const { buildings } = json("data/buildings.json"), { units } = json("data/units.json"), manifest = json("client/public/models/models.json");
const materials = new Set("stone stone_dark plaster wood wood_dark thatch tile metal brass cloth team skin leather foliage trunk wheat water glow dirt hide rock".split(" "));
const props = `palm_a palm_b palm_c tree_a tree_b bush_a bush_b rock_a rock_b rock_c stone_deposit iron_deposit cliff_a ruin_a ruin_b fruit_tree
  reeds crate barrel cart market_stall banner torch horse camel goat gazelle rubble_small rubble_large scaffold boat arrow bolt javelin boulder villager_b`.split(/\s+/);
const joined = ["palisade", "sandstone_wall", "reinforced_wall", "barricade", "aqueduct", "trench", "irrigation_canal"];
const people = ["body", "head", "arm_l", "arm_r", "leg_l", "leg_r"], horse = ["horse", "horse_head", "horse_leg_fl", "horse_leg_fr", "horse_leg_bl", "horse_leg_br"];

/** key: { size in metres, most triangles, moving parts it must have } */
const wanted = new Map();
for (const b of buildings) wanted.set(b.key, { size: b.size.map((n) => n * 2), most: ["keep", "mosque"].includes(b.key) ? 9000 : 4000, top: b.top && (b.height ?? 2) * 2 });
for (const key of joined) wanted.set(`${key}_edge`, { size: [2, 2], most: 600, slack: 0.4 });
const classes = { cavalry: [1100, [...people, ...horse]], siege: [2000, []] };
for (const u of units) {
  const [most, parts] = classes[u.class] ?? [600, people];
  wanted.set(u.key, u.key === "caravan" ? { most: 2000 } : { most, parts });
}
for (const key of props) wanted.set(key, { most: key.startsWith("palm") ? 400 : 1600 });
wanted.get("villager_b").parts = people;
wanted.get("gatehouse").parts = ["gate"];
wanted.get("drawbridge").parts = ["deck"];
wanted.get("windmill").parts = ["sails"];

const problems = [], files = new Set(readdirSync(dir).filter((f) => f.endsWith(".glb")).map((f) => f.slice(0, -4)));
let bytes = 0;
for (const [key, want] of wanted) if (!files.has(key)) problems.push(`${key}: no model`);
for (const key of files) {
  const raw = readFileSync(new URL(`${key}.glb`, dir)), nodes = readGlb(raw), entry = manifest[key], want = wanted.get(key) ?? { most: 4000 };
  const say = (text) => problems.push(`${key}: ${text}`);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  const parts = new Set();
  for (const node of nodes) {
    const [material, part] = node.name.split(":").reverse();
    if (!materials.has(material)) say(`unknown material ${node.name}`);
    if (part) parts.add(part);
    triangles += node.indices.length / 3;
    const p = node.attribute("POSITION");
    if (p.some((v) => !Number.isFinite(v))) say(`${node.name} has broken coordinates`);
    // Flags and sails may swing out over the neighbours.
    if (part?.startsWith("flag") || part === "sails") continue;
    p.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
  }
  bytes += raw.length;
  if (triangles > want.most) say(`${triangles} triangles, budget ${want.most}`);
  if (want.size) for (const [axis, size] of [[0, want.size[0]], [2, want.size[1]]]) {
    const over = Math.max(-min[axis], max[axis]) - size / 2;
    if (over > (want.slack ?? 0.15)) say(`${over.toFixed(2)} m outside its footprint along ${"xyz"[axis]}`);
  }
  // Piers reach down into the water.
  if (min[1] < (key === "fishing_dock" ? -2 : -0.6) || min[1] > 0.3) say(`lowest point is ${min[1].toFixed(2)} m`);
  if (want.top && max[1] < want.top - 0.05) say(`top is ${max[1].toFixed(2)} m, units walk at ${want.top} m`);
  if (!entry) say("missing from models.json");
  for (const part of want.parts ?? []) if (!parts.has(part)) say(`no part ${part}`);
  for (const part of parts) if (!entry?.parts[part]) say(`part ${part} has no pivot`);
  for (const [part, { parent }] of Object.entries(entry?.parts ?? {})) {
    if (!parts.has(part)) say(`pivot for missing part ${part}`);
    if (parent && !entry.parts[parent]) say(`part ${part} hangs on missing ${parent}`);
  }
  if (process.argv.includes("--list")) console.log(`${key.padEnd(24)}${String(triangles).padStart(6)} tris  ${min.map((v, i) => (max[i] - v).toFixed(1)).join(" x ")} m  ${nodes.length} nodes`);
}
if (problems.length) { console.error(problems.join("\n")); process.exitCode = 1; }
console.log(`${files.size} models, ${(bytes / 1e6).toFixed(1)} MB, ${problems.length} problems`);
