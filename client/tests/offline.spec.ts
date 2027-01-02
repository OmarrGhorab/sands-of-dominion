import { readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "allow" });

const FILES = readdirSync(new URL("../public/", import.meta.url), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length;

test("after one match the game starts and plays without a network", async ({ page, context }) => {
  const errors: string[] = [], missing: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("requestfailed", (request) => missing.push(new URL(request.url()).pathname));
  await page.addInitScript(() => { localStorage.setItem("sod.settings", JSON.stringify({ quality: "low", language: "en", hints: false })); });
  await page.goto("/?play&sharpness=0.25");
  await expect.poll(() => page.evaluate(async () => Object.keys((await (await caches.match("/offline.json"))?.json()) ?? {}).length), { timeout: 90_000 }).toBe(FILES);

  missing.length = 0;
  await context.setOffline(true);
  await page.goto("/?sharpness=0.25");
  await page.getByRole("button", { name: "Skirmish" }).click();
  await page.getByRole("radio", { name: "Ruined city" }).or(page.getByRole("button", { name: "Ruined city" })).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.waitForFunction(() => window.sod?.match.tick > 5 && !window.sod.world.loading, undefined, { timeout: 60_000 });
  expect(missing).toEqual([]);
  expect(errors).toEqual([]);
});
