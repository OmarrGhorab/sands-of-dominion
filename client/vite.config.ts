import { defineConfig } from "vitest/config";

export default defineConfig({
  build: { target: "es2023", chunkSizeWarningLimit: 1500 },
  worker: { format: "es" },
  test: { include: ["src/**/*.test.ts"] },
});
