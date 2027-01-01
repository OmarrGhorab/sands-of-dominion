import { readFileSync } from "node:fs";
import type { ProxyOptions } from "vite";
import { defineConfig } from "vitest/config";

const { version } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as { version: string };

/** `SOD_SERVER=http://127.0.0.1:8080` puts the game server behind the same address, as Caddy does in production. */
const server = process.env["SOD_SERVER"];
const proxy: Record<string, string | ProxyOptions> = server ? { "/api": server, "/ws": { target: server.replace(/^http/, "ws"), ws: true } } : {};

export default defineConfig({
  server: { proxy },
  preview: { proxy },
  define: { __VERSION__: JSON.stringify(version) },
  build: { target: "es2023", chunkSizeWarningLimit: 1500 },
  worker: { format: "es" },
  test: { include: ["src/**/*.test.ts"] },
});
