import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

test("the packed game plays as a file, without a server", async ({ page }, info) => {
  const file = info.outputPath("Sands of Dominion.html");
  execFileSync(process.execPath, [fileURLToPath(new URL("../../tools/scripts/pack-game.mjs", import.meta.url)), file]);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  const ready = () => page.waitForFunction(() => window.sod?.match.tick > 5 && !window.sod.world.loading, undefined, { timeout: 60_000 });

  await page.goto(`${pathToFileURL(file)}?sharpness=0.25`);
  await page.evaluate(() => localStorage.setItem("sod.settings", JSON.stringify({ quality: "low", language: "en", hints: false })));
  await page.reload();
  await page.getByRole("button", { name: "Skirmish" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await ready();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Palisade" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => [...document.images].filter((image) => !image.naturalWidth).length)).toBe(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("F5");
  await expect(page.getByText("Game saved")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Load game" }).click();
  await page.getByRole("button", { name: "Load", exact: true }).click();
  await ready();
  expect(errors).toEqual([]);
});
