import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { Reject } from "../src/generated/interface";
import { commands } from "../src/input/orders";

test("the packed game plays as a file, without a server", async ({ page }, info) => {
  test.slow();
  const file = info.outputPath("Sands of Dominion.html");
  execFileSync(process.execPath, [fileURLToPath(new URL("../../tools/scripts/pack-game.mjs", import.meta.url)), file]);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  const ready = () => page.waitForFunction(() => window.sod?.match.tick > 5 && !window.sod.world.loading, undefined, { timeout: 60_000 });

  await page.goto(`${pathToFileURL(file)}?sharpness=0.25&clip=144x1`);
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

  // The video of the best moment needs a second worker, and music and sounds as files.
  await page.evaluate(() => window.sod.match.setSpeed(40));
  await page.waitForFunction(() => window.sod.hud.model.seconds > 75);
  expect(await page.evaluate((words) => window.sod.match.send(words), commands.surrender())).toBe(Reject.ok);
  await page.evaluate(() => window.sod.match.setPaused(true));
  await page.getByRole("button", { name: "Make the video" }).click();
  await expect(page.getByRole("button", { name: "Save video" })).toBeVisible({ timeout: 90_000 });
  expect(errors).toEqual([]);
});
