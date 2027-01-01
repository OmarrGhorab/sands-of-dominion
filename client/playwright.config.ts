import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  timeout: 120_000,
  // Browsers without a GPU draw on the processor, and a few frames a second still have to pass.
  expect: { timeout: 20_000 },
  workers: 2,
  use: { baseURL: "http://localhost:4173", viewport: { width: 1280, height: 720 }, trace: "retain-on-failure", launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
  webServer: { command: "npx vite preview --port 4173 --strictPort", port: 4173, reuseExistingServer: !process.env.CI, stdout: "ignore" },
});
