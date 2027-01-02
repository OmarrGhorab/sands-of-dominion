// Checks the skinned figures against the data: every person, rider and animal of the house has one, inside its budget, with the clips its
// kind needs and whole weights, and every unit a picture for the panels. Usage: node check_figures.mjs [--write], which also renews the catalogue the game reads.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";

const root = new URL("../../", import.meta.url), dir = new URL("client/public/figures/", root);
const { units } = JSON.parse(readFileSync(new URL("data/units.json", root), "utf8"));
const VERTEX = 20, PICTURES = ["color", "surface", "normal"];
/** Most triangles per level of detail: on foot, mounted, birds. */
const BUDGET = [[6200, 11000, 1600], [1900, 3400, 500], [620, 1050, 200]];

/** Units with a second look. */
const SECOND = ["villager", "militia", "spearman", "swordsman", "shieldman", "archer", "crossbowman", "longbowman", "fire_archer", "javelin_thrower",
  "heavy_infantry", "halberdier", "engineer", "mercenary"];

const wanted = new Map();
for (const key of ["horse", "donkey", "goat", "sheep", "cow", "cow_b", "dog", "dog_b"]) wanted.set(key, key === "horse" || key === "donkey" ? ["work"] : ["work", "sit"]);
wanted.set("camel", ["sit"]).set("gazelle", ["work", "sit", "die"]);
for (const key of ["lion", "lion_b"]) wanted.set(key, ["attack", "sit", "die"]);
/** Birds are small on screen, and made of little. */
const BIRDS = ["hen", "rooster", "dove", "crow"];
for (const key of BIRDS) wanted.set(key, ["work", "fly", "glide"]);
/** Who lives in a castle without being a unit. */
const FOLK = { child: ["cheer"], child_b: ["cheer"], woman: ["work", "carry", "cheer"], woman_b: ["work", "carry", "cheer"], elder: [], merchant: ["cheer"], musician: ["work"], juggler: ["work", "cheer"] };
for (const [key, clips] of Object.entries(FOLK)) wanted.set(key, ["sit", "talk", ...clips]);
for (const unit of units) {
  if (unit.class === "siege") continue;
  const clips = unit.key === "caravan" ? [] : unit.class === "civilian" ? ["work", "carry", "repair"] : unit.projectile ? ["shoot"] : unit.heals ? ["work"] : unit.repairs ? ["attack", "repair"] : ["attack"];
  if (unit.class === "civilian" && unit.key !== "caravan") clips.push("sit", "talk", "cheer");
  for (const look of SECOND.includes(unit.key) ? [unit.key, `${unit.key}_b`] : [unit.key]) wanted.set(look, [...clips, "die"]);
}
/** Who has to carry fire. */
const burning = new Set(units.filter((unit) => unit.projectile === "fire_arrow").map((unit) => unit.key));
const large = new Set(["horse", "donkey", "camel", "goat", "sheep", "cow", "cow_b", "dog", "dog_b", "gazelle", "lion", "lion_b", "caravan", ...units.filter((unit) => unit.class === "cavalry").map((unit) => unit.key)]);

const problems = [], catalogue = {};
for (const [key, clips] of wanted) {
  const say = (text) => problems.push(`${key}: ${text}`);
  const path = new URL(`${key}.fig`, dir);
  if (!existsSync(path)) { say("no figure"); continue; }
  for (const kind of PICTURES) if (!existsSync(new URL(`${key}.${kind}.webp`, dir))) say(`no ${kind} picture`);
  const file = readFileSync(path), length = file.readUInt32LE(0), body = file.subarray(4 + length);
  const head = JSON.parse(file.subarray(4, 4 + length).toString());
  for (const clip of ["idle", "walk", "run", ...clips]) if (!head.clips[clip]) say(`no ${clip} clip`);
  for (const clip of ["walk", "run"]) if (!(head.clips[clip]?.stride > 0.5)) say(`${clip} covers no ground`);
  if (burning.has(key.replace(/_b$/, "")) !== (head.wick?.bone < head.bones)) say("fire in the wrong hands");
  const rows = Object.values(head.clips).reduce((most, clip) => Math.max(most, clip.first + clip.count), 0);
  if (head.poses[1] !== rows * head.bones * 24) say(`${head.poses[1]} bytes of poses for ${rows} moments of ${head.bones} bones`);
  const triangles = head.levels.map(({ vertices: [first, count], indices: [start, size] }, level) => {
    if (size / 3 > BUDGET[level][large.has(key) ? 1 : BIRDS.includes(key) ? 2 : 0]) say(`level ${level} has ${size / 3} triangles`);
    for (let i = 0; i < size; i++) if (body.readUInt16LE(head.indices[0] + (start + i) * 2) >= count) { say(`level ${level} points past its vertices`); break; }
    for (let i = first; i < first + count; i++) {
      const at = head.vertices[0] + i * VERTEX;
      if (body[at + 16] + body[at + 17] + body[at + 18] + body[at + 19] !== 255) { say(`level ${level} has weights that do not add up`); break; }
      if (Math.max(...body.subarray(at + 12, at + 16)) >= head.bones) { say(`level ${level} follows a bone that is not there`); break; }
    }
    return size / 3;
  });
  const bytes = [`${key}.fig`, ...PICTURES.map((kind) => `${key}.${kind}.webp`)].reduce((sum, name) => sum + (existsSync(new URL(name, dir)) ? statSync(new URL(name, dir)).size : 0), 0);
  catalogue[key] = { triangles, bytes };
}
for (const name of existsSync(dir) ? readdirSync(dir) : []) if (name !== "figures.json" && !wanted.has(name.split(".")[0])) problems.push(`${name}: belongs to nobody`);

const pictures = new URL("client/public/units/", root), shown = existsSync(pictures) ? readdirSync(pictures) : [];
for (const { key } of units) if (!shown.includes(`${key}.webp`)) problems.push(`${key}: no picture for the panels`);
for (const name of shown) if (!units.some(({ key }) => name === `${key}.webp`)) problems.push(`units/${name}: belongs to nobody`);

const text = `{\n${Object.entries(catalogue).map(([key, entry]) => `  ${JSON.stringify(key)}: ${JSON.stringify(entry)}`).join(",\n")}\n}\n`;
const list = new URL("figures.json", dir);
if (process.argv.includes("--write")) writeFileSync(list, text);
else if (!existsSync(list) || readFileSync(list, "utf8") !== text) problems.push("figures.json is out of date, run with --write");
const total = Object.values(catalogue).reduce((sum, entry) => sum + entry.bytes, 0);
console.log(`${Object.keys(catalogue).length} figures, ${(total / 1e6).toFixed(1)} MB`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
