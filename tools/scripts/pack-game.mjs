#!/usr/bin/env node
// Packs the built client into one HTML file that plays with a double-click: no server, no installation.
// Usage: node tools/scripts/pack-game.mjs <output.html>, after `npm run build` in client/.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = process.argv[2];
if (!out) throw new Error("Usage: node tools/scripts/pack-game.mjs <output.html>");
const dist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
const TYPES = { ".css": "text/css", ".glb": "model/gltf-binary", ".js": "text/javascript", ".json": "application/json", ".mp3": "audio/mpeg", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".webp": "image/webp", ".woff2": "font/woff2" };
const read = (path) => readFileSync(join(dist, path));
const base64 = (path) => read(path).toString("base64");
const typeOf = (path) => TYPES[extname(path)] ?? "application/octet-stream";

const page = read("index.html").toString();
const one = (pattern) => {
  const found = page.match(pattern);
  if (!found) throw new Error(`index.html has nothing like ${pattern}`);
  return found[1];
};
const main = one(/<script type="module"[^>]* src="([^"]+)"/), styles = one(/<link rel="stylesheet"[^>]* href="([^"]+)"/);
const style = one(/<style>([^<]*)<\/style>/), title = one(/<title>([^<]*)<\/title>/);

// A page that was opened as a file may not read the files beside it, so everything the game asks for is inside the page.
const inline = new Set([main, styles, "/index.html", "/offline.js", "/manifest.webmanifest"]);
const files = readdirSync(dist, { recursive: true }).map((path) => `/${path.replaceAll("\\", "/")}`).filter((path) => statSync(join(dist, path)).isFile() && !inline.has(path) && !path.startsWith("/fonts/") && !path.endsWith(".txt")).sort();

/** Runs in the page before the game. Answers for the game's own addresses, and leaves every other address alone. */
function shelf() {
  const kept = new Map(), urls = new Map();
  // On Windows the root of a file's address holds the drive: "/units/archer.webp" is asked for as "file:///C:/units/archer.webp".
  const root = new URL("/", document.baseURI).href;
  const pathOf = (address) => {
    const { href } = new URL(address, document.baseURI);
    return href.startsWith(root) ? decodeURIComponent(href.slice(root.length - 1)) : undefined;
  };
  const take = (path) => {
    let blob = kept.get(path);
    const element = blob || !path ? undefined : document.querySelector(`script[data-file="${CSS.escape(path)}"]`);
    if (element) {
      blob = new Blob([Uint8Array.from(atob(element.textContent), (one) => one.charCodeAt(0))], { type: element.dataset.type });
      kept.set(path, blob);
      element.remove();
    }
    return blob;
  };
  const urlOf = (address) => {
    const path = pathOf(address), blob = take(path);
    if (!blob) return address;
    if (!urls.has(path)) urls.set(path, URL.createObjectURL(blob));
    return urls.get(path);
  };

  const ask = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const blob = take(pathOf(input instanceof Request ? input.url : input));
    return blob ? new Response(blob, { headers: { "content-type": blob.type } }) : ask(input, init);
  };
  const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  Object.defineProperty(HTMLImageElement.prototype, "src", { ...source, set(address) { source.set.call(this, urlOf(address)); } });
  // Started as an ordinary script: a page opened as a file may not start a module from an address made here.
  window.Worker = class extends Worker {
    constructor(address) { super(urlOf(address)); }
  };
}

/** A worker can neither look into the page nor ask it for a file, so the one file it needs, the rules, travels inside it. */
const rules = files.find((path) => path.endsWith(".wasm"));
function worker(path) {
  const text = read(path).toString();
  if (text.split("fetch(").length !== 2 || !text.includes(rules)) throw new Error(`${path} should ask for the rules and for nothing else`);
  return Buffer.from(`"use strict";self.fetch=async()=>new Response(Uint8Array.from(atob("${base64(rules)}"),(one)=>one.charCodeAt(0)));\n${text}`).toString("base64");
}

const script = (text) => text.replaceAll(/<(\/script|!--)/gi, "\\x3c$1");
const css = read(styles).toString().replaceAll(/url\((\/[^)]+)\)/g, (_, path) => `url(data:${typeOf(path)};base64,${base64(path)})`);
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<style>${style}</style>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${base64("/icons/icon.svg")}">
<style>${css}</style>
</head>
<body>
<div id="world"></div>
<div id="interface"></div>
${files.map((path) => `<script type="text/plain" data-file="${path}" data-type="${typeOf(path)}">${path.endsWith(".js") ? worker(path) : base64(path)}</script>`).join("\n")}
<script>(${shelf})();</script>
<script type="module">${script(read(main).toString())}</script>
</body>
</html>
`;
writeFileSync(out, html);
console.log(`${out}: ${files.length} files, ${(html.length / 1e6).toFixed(0)} MB`);
