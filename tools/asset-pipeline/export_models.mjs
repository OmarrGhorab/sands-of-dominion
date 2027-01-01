// Builds studio/models with Bloodshot and exports every model to client/public/models, with models.json.
// Usage: BLOODSHOT_HOME=... node export_models.mjs        (env.sh lists the toolchain it needs)
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readGlb, writeGlb } from "./glb.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const bloodshot = process.env.BLOODSHOT_HOME;
if (!bloodshot) throw new Error("source tools/asset-pipeline/env.sh first");
const film = join(bloodshot, "src/examples/studies/sod_models"), out = join(root, "client/public/models");
rmSync(film, { recursive: true, force: true });
cpSync(join(root, "studio/models"), film, { recursive: true });
execFileSync("nice", ["./scripts/bloodshot", "build", "sod_models"], { cwd: bloodshot, stdio: "inherit" });

const scratch = mkdtempSync(join(tmpdir(), "sod-models-")), manifest = {};
const round = (v) => Math.round(v * 1000) / 1000 + 0;
for (let index = 0; ; index++) {
  const file = join(scratch, "model.glb");
  execFileSync(join(bloodshot, "target/sod_models"), ["--set", `model=${index}`, "--export-glb", file], { stdio: "pipe" });
  const nodes = readGlb(readFileSync(file));
  const key = nodes.find((n) => n.name.startsWith("@model:")).name.slice(7);
  if (!key) break; // Past the end of the catalog.
  if (manifest[key]) throw new Error(`two models are called ${key}`);
  const entry = (manifest[key] = { parts: {}, anchors: {} });
  for (const { name, origin } of nodes) {
    const [kind, what, parent] = name.split(":");
    if (kind === "@pivot") entry.parts[what] = { pivot: origin.map(round), ...(parent && { parent }) };
    if (kind === "@anchor") (entry.anchors[what] ??= []).push(origin.map(round));
  }
  writeFileSync(join(out, `${key}.glb`), writeGlb(nodes.filter((n) => !n.name.startsWith("@"))));
}
rmSync(scratch, { recursive: true });
for (const file of readdirSync(out)) if (file.endsWith(".glb") && !manifest[file.slice(0, -4)]) rmSync(join(out, file));
const lines = Object.entries(manifest).map(([key, entry]) => `  ${JSON.stringify(key)}: ${JSON.stringify(entry)}`);
writeFileSync(join(out, "models.json"), `{\n${lines.join(",\n")}\n}\n`);
console.log(`${lines.length} models exported`);
