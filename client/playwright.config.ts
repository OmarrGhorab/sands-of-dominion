import { defineConfig } from "@playwright/test";

/** The online test brings its own server, and with it its own address. */
const port = Number(process.env["CLIENT_PORT"] ?? 4173);

export default defineConfig({
  testDir: "tests",
  timeout: 120_000,
  // Browsers without a GPU draw on the processor, and a few frames a second still have to pass.
  expect: { timeout: 20_000 },
  workers: 2,
  // Each test has its own storage, and would fetch the whole game to play without a network.
  use: { serviceWorkers: "block", baseURL: `http://localhost:${port}`, viewport: { width: 1280, height: 720 }, trace: "retain-on-failure", launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
  webServer: { command: `npx vite preview --port ${port} --strictPort`, port, reuseExistingServer: !process.env.CI, stdout: "ignore" },
});
