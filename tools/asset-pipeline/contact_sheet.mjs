// Renders models from the game's camera angle into one image, to judge them by eye.
// Usage: node contact_sheet.mjs out.png keep house ... [--columns 4] [--cell 480x420] [--angle 45] [--span metres]
//        node contact_sheet.mjs out.png --scene scene.json   ({ cells, columns, cell } as in contact_sheet_page.mjs)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname } from "node:path";
import { parseArgs } from "node:util";

const require = createRequire(new URL("../../client/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  columns: { type: "string", default: "4" }, cell: { type: "string", default: "480x420" }, angle: { type: "string", default: "45" },
  pitch: { type: "string", default: "35" }, span: { type: "string" }, scene: { type: "string" },
} });
const [out, ...keys] = positionals, root = new URL("../../", import.meta.url);
const sheet = values.scene ? JSON.parse(await readFile(values.scene, "utf8")) : {
  columns: Math.min(keys.length, +values.columns), cell: values.cell.split("x").map(Number),
  cells: keys.map((key) => {
    // `wall+edge` overlays pieces that the game draws together.
    return { label: key, items: key.split("+").map((k) => ({ key: k })), span: values.span && +values.span };
  }),
};
const types = { ".mjs": "text/javascript", ".js": "text/javascript", ".html": "text/html" };
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://x").pathname;
  const file = path.startsWith("/three/") ? `client/node_modules${path}` : path.startsWith("/models/") ? `client/public${path}` : `tools/asset-pipeline${path}`;
  try { response.setHeader("content-type", types[extname(path)] ?? "application/octet-stream").end(await readFile(new URL(file, root))); } catch { response.writeHead(404).end(); }
}).listen(0);
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const rows = Math.ceil(sheet.cells.length / sheet.columns);
  const page = await browser.newPage({ viewport: { width: sheet.columns * sheet.cell[0], height: rows * sheet.cell[1] } });
  page.on("pageerror", (e) => console.error(String(e)));
  await page.goto(`http://localhost:${server.address().port}/contact_sheet.html`);
  await page.waitForFunction("window.draw");
  await page.evaluate((s) => window.draw(s), { angle: +values.angle, pitch: +values.pitch, ...sheet });
  await page.screenshot({ path: out });
} finally { await browser.close(); server.close(); }
