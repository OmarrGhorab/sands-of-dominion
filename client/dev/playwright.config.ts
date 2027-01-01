import { defineConfig } from "@playwright/test";

/** Runs the interface over the workbench page, which only the development server serves. */
export default defineConfig({
  testDir: ".",
  outputDir: "../test-results/interface",
  timeout: 45_000,
  workers: 2,
  use: { baseURL: "http://localhost:4174", viewport: { width: 1280, height: 720 }, trace: "retain-on-failure" },
  projects: [{ name: "en" }, { name: "ar" }],
  webServer: { command: "npx vite --port 4174 --strictPort", cwd: "..", port: 4174, reuseExistingServer: !process.env.CI },
});
