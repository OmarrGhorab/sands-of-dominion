/**
 * Draws words in the fonts of the game, each as a transparent picture of 1920x1080. Called by cut.py.
 * Usage: node cards.mjs <list.json> <folder>      the list: [{ name, style, text, language, height }]
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const client = new URL("../../client/", import.meta.url);
const { chromium } = createRequire(new URL("package.json", client))("@playwright/test");
const [, , list, folder] = process.argv;
const font = (name, file, weight) => `@font-face { font-family: "${name}"; font-weight: ${weight}; src: url(data:font/woff2;base64,${readFileSync(new URL(`public/fonts/${file}.woff2`, client)).toString("base64")}); }`;
const faces = [font("Name", "almendra-latin-700", 700), font("Name Arabic", "aref-ruqaa-arabic-700", 700), ...[400, 500, 700].map((w) => font("Text", `alegreya-sans-latin-${w}`, w)), ...[400, 700].map((w) => font("Text Arabic", `almarai-arabic-${w}`, w))].join("\n");

// The black bar below a wide picture holds its subtitles.
const STYLES = `
  body { margin: 0; width: 1920px; height: 1080px; background: transparent; position: relative; font-family: "Text", "Text Arabic"; color: #fff; }
  p { margin: 0; position: absolute; left: 0; right: 0; text-align: center; white-space: nowrap; text-wrap: balance; }
  .subtitle { font: 500 46px/1.3 "Text", "Text Arabic"; bottom: 74px; text-shadow: 0 0 3px #000, 0 2px 14px #000c; }
  .wide .subtitle { bottom: 39px; color: #f2ece0; text-shadow: none; }
  .name { font: 700 158px/1 "Name", "Name Arabic"; letter-spacing: 0.045em; top: 410px; color: #f5d79b; text-shadow: 0 0 70px #f2a90066, 0 4px 30px #0009; }
  .sky .name { top: 236px; color: #fff4dc; text-shadow: 0 3px 44px #3c1a00d0, 0 0 12px #3c1a0070; } .sky .play { top: 424px; text-shadow: 0 0 16px #3c1a00, 0 0 5px #3c1a00b0; }
  .high .name { top: 210px; } .high .play { top: 410px; }
  .play { font: 500 42px/1 "Text", "Text Arabic"; letter-spacing: 0.3em; text-indent: 0.3em; text-transform: uppercase; top: 610px; text-shadow: 0 2px 16px #000c; }
  .count { font: 700 380px/0.8 "Name"; left: 110px; right: auto; bottom: 150px; text-shadow: 0 0 60px #f2a90088, 0 8px 40px #000b; }
  .label { font: 700 46px/1 "Text", "Text Arabic"; letter-spacing: 0.24em; text-transform: uppercase; left: 118px; right: auto; bottom: 82px; color: #ffc53d; text-shadow: 0 2px 16px #000, 0 0 4px #000a; }
  .shout { font: 700 190px/1 "Text", "Text Arabic"; letter-spacing: 0.12em; text-indent: 0.12em; text-transform: uppercase; bottom: 200px; text-shadow: 0 0 50px #000a, 0 6px 30px #000c; }
  .under { font: 700 84px/1 "Text", "Text Arabic"; letter-spacing: 0.24em; text-indent: 0.24em; text-transform: uppercase; bottom: 120px; }
  [lang=ar] p { letter-spacing: 0 !important; text-indent: 0; }
  [lang=ar] .name { font-size: 200px; margin-top: -24px; }
  [lang=ar] .count, [lang=ar] .label { left: auto; right: 118px; }`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.setContent(`<style>${faces}${STYLES}</style>`);
for (const { name, style, text, language, place } of JSON.parse(readFileSync(list, "utf8"))) {
  await page.evaluate(([style, text, language, place]) => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.body.className = place;
    const words = document.createElement("p");
    words.className = style;
    words.textContent = text;
    document.body.replaceChildren(words);
  }, [style, text, language, place]);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${folder}/${name}.png`, omitBackground: true });
}
await browser.close();
