/**
 * Films shots of `client/dev/film/shots.ts`, one frame at a time, on a clock of its own. Needs `npm run dev` in `client/`.
 * Usage: node studio/trailer/shoot.mjs <shot> <folder> [--from 0] [--to seconds] [--step 1] [--rate 24] [--size 1920x1080] [--scale 1] [--plain]
 *        ... --listen writes sounds.json instead: what can be heard, when, how far away and on which side.
 * Writes one picture per frame; `--step 24` draws every 24th for a quick look.
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";

const { chromium } = createRequire(new URL("../../client/package.json", import.meta.url))("@playwright/test");
const [, , shot, folder, ...rest] = process.argv;
const option = (name, otherwise) => { const at = rest.indexOf(`--${name}`); return at < 0 ? otherwise : rest[at + 1]; };
const rate = Number(option("rate", 24));
const step = Number(option("step", 1));
const [width, height] = option("size", "1920x1080").split("x").map(Number);
mkdirSync(folder, { recursive: true });

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(option("scale", 1)) });
page.on("console", (message) => { if (message.type() === "error" || message.type() === "warning") console.error(message.text().slice(0, 400)); });
page.on("pageerror", (error) => console.error(String(error)));
await page.addInitScript(() => {
  // Time passes only when a frame is asked for, and chance repeats itself.
  let waiting = [];
  window.clock = { now: 0 };
  performance.now = () => window.clock.now;
  window.requestAnimationFrame = (call) => waiting.push(call);
  window.cancelAnimationFrame = () => {};
  let state = 7;
  Math.random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  window.advance = (milliseconds) => { window.clock.now += milliseconds; const calls = waiting; waiting = []; for (const call of calls) call(window.clock.now); };
});
const plain = rest.includes("--plain") ? "&plain" : "";
await page.goto(`${process.env.CLIENT ?? "http://localhost:5173"}/dev/film/${option("page", "index")}.html?shot=${shot}${plain}`);
await page.waitForSelector("body[data-ready]", { state: "attached", timeout: 120_000 });
const begun = Date.now();
/** Figures and models are only fetched once somebody needs them, so the clock creeps until everything is there. */
const settle = async (times) => { for (let calm = 0; calm < times;) { await page.evaluate(() => window.advance(0.01)); await page.waitForTimeout(150); calm = (await page.evaluate(() => window.film.loading)) ? 0 : calm + 1; } };
await settle(3);
const { seconds, warm } = await page.evaluate(() => window.film);
const from = Number(option("from", 0));
const to = Number(option("to", seconds));
console.log(`${shot}: loaded in ${((Date.now() - begun) / 1000).toFixed(1)} s`);
// The world runs up to the first frame without being drawn.
await page.evaluate((until) => window.film.skip(until), warm + from);
await settle(2);
if (rest.includes("--listen")) {
  await page.evaluate((length) => window.film.skip(length), to - from);
  writeFileSync(`${folder}/sounds.json`, JSON.stringify((await page.evaluate(() => window.film.heard)).filter(([at]) => at >= from - 0.5)));
  await browser.close();
  process.exit();
}
const first = Math.round(from * rate);
const last = Math.round(to * rate);
const start = Date.now();
for (let frame = first; frame < last; frame += step) {
  await page.evaluate((ms) => window.advance(ms), 1000 / rate);
  if (await page.evaluate(() => window.film.loading)) await settle(1);
  await page.screenshot({ path: `${folder}/${String(frame).padStart(5, "0")}.png`, animations: "allow" });
  for (let i = 1; i < step; i++) await page.evaluate((ms) => window.film.skip(ms), 1 / rate);
}
const drawn = Math.ceil((last - first) / step);
console.log(`${shot}: ${drawn} frames, ${((Date.now() - start) / 1000 / drawn).toFixed(2)} s each`);
await browser.close();
