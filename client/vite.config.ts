import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin, ProxyOptions } from "vite";
import { defineConfig } from "vitest/config";

const { version } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as { version: string };

/** `SOD_SERVER=http://127.0.0.1:8080` puts the game server behind the same address, as Caddy does in production. */
const server = process.env["SOD_SERVER"];
const proxy: Record<string, string | ProxyOptions> = server ? { "/api": server, "/ws": { target: server.replace(/^http/, "ws"), ws: true } } : {};

/** Tells the service worker what belongs to the game, which is known only once everything else is built. */
const offline: Plugin = {
  name: "offline",
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((name) => name.startsWith("assets/")).sort().map((name) => `/${name}`);
    const root = new URL("public/", import.meta.url);
    const others = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
    const marks = Object.fromEntries(others.map((path) => [`/${relative(fileURLToPath(root), path).replaceAll("\\", "/")}`, createHash("sha256").update(readFileSync(path)).digest("base64url").slice(0, 8)]));
    for (const chunk of Object.values(bundle)) if (chunk.type === "chunk" && chunk.name === "offline") chunk.code = chunk.code.replace("__FILES__", JSON.stringify(files)).replace("__OTHERS__", JSON.stringify(marks));
  },
};

export default defineConfig({
  plugins: [offline],
  server: { proxy },
  preview: { proxy },
  define: { __VERSION__: JSON.stringify(version) },
  build: {
    target: "es2023", chunkSizeWarningLimit: 1800,
    rollupOptions: {
      input: { index: "index.html", offline: "src/offline/worker.ts" },
      // The browser asks for the worker by one name, and it may only answer for what lies beside or below it.
      output: { entryFileNames: ({ name }) => (name === "offline" ? "offline.js" : "assets/[name]-[hash].js") },
    },
  },
  worker: { format: "es" },
  test: { include: ["src/**/*.test.ts"] },
});
