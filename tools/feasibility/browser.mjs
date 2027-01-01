// Runs the scenario in a real browser worker, and compares it with Node. Usage: node browser.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { runScenario } from "./sim.mjs";
const require = createRequire(execSync("npm root -g").toString().trim() + "/");
const { chromium } = require("playwright");
const root = new URL("../../", import.meta.url);
const files = { "/sim.mjs": ["tools/feasibility/sim.mjs", "text/javascript"], "/sod.wasm": ["build/sod.wasm", "application/wasm"] };
const worker = `import { runScenario } from "/sim.mjs";
const { positions, ...r } = await runScenario(await (await fetch("/sod.wasm")).arrayBuffer());
postMessage(r);`;
const server = createServer(async (req, res) => {
  if (files[req.url]) return res.setHeader("content-type", files[req.url][1]).end(await readFile(new URL(files[req.url][0], root)));
  if (req.url === "/worker.mjs") return res.setHeader("content-type", "text/javascript").end(worker);
  res.setHeader("content-type", "text/html").end("<!doctype html>");
}).listen(0);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${server.address().port}/`);
  const inBrowser = await page.evaluate(() => new Promise((ok, no) => {
    const w = new Worker("/worker.mjs", { type: "module" });
    w.onmessage = (e) => ok(e.data); w.onerror = (e) => no(new Error(e.message));
  }));
  const inNode = await runScenario(await readFile(new URL("build/sod.wasm", root)));
  console.log(JSON.stringify({ host: `chromium ${browser.version()}`, ...inBrowser }));
  if (JSON.stringify(inBrowser.checksums) !== JSON.stringify(inNode.checksums)) throw new Error("browser and Node checksums differ");
} finally { await browser.close(); server.close(); }
