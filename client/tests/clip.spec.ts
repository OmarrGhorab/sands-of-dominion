import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Reject } from "../src/generated/interface";
import { commands } from "../src/input/orders";

/** After a match its best moment becomes a video. Filmed small and with few pictures, because the processor has to draw them. */
const SMALL = "sharpness=0.1&clip=144x1";
// Half a minute of film takes as long to draw here. A busy machine of the checks has needed three times that.
test.describe.configure({ timeout: 300_000 });

async function lose(page: Page, language: "en" | "ar"): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript((chosen) => localStorage.setItem("sod.settings", JSON.stringify({ quality: "low", language: chosen, hints: false })), language);
  await page.goto(`/?play&${SMALL}`);
  await page.waitForFunction(() => window.sod?.match.tick > 5 && !window.sod.world.loading, undefined, { timeout: 45_000 });
  await page.evaluate(() => window.sod.match.setSpeed(40));
  await page.waitForFunction(() => window.sod.hud.model.seconds > 75);
  expect(await page.evaluate((words) => window.sod.match.send(words), commands.surrender())).toBe(Reject.ok);
  // The world goes on behind the results, which costs the processor more than it is worth here.
  await page.evaluate(() => window.sod.match.setPaused(true));
  return errors;
}

const violations = async (page: Page): Promise<string[]> => (await new AxeBuilder({ page }).include(".sod-clip").analyze()).violations.map(({ id, nodes }) => `${id}: ${nodes[0]!.html}`);

test("the best moment of a match becomes an upright video with sound", async ({ page }) => {
  const errors = await lose(page, "en");
  const card = page.getByRole("region", { name: "Your best moment" });
  // Nobody asked for it, and this machine is slow: the game waits for a word.
  await card.getByRole("button", { name: "Make the video" }).click();
  await expect(card.getByRole("progressbar")).toBeVisible();
  const save = card.getByRole("button", { name: "Save video" });
  await expect(save).toBeVisible({ timeout: 240_000 });

  const video = card.locator("video");
  expect(await video.evaluate(async (one: HTMLVideoElement) => {
    if (one.readyState < 1) await new Promise((resolve) => one.addEventListener("loadedmetadata", resolve, { once: true }));
    return [one.videoWidth, one.videoHeight, Math.round(one.duration)];
  })).toEqual([144, 256, 30]);
  await card.getByRole("button", { name: "Play the video" }).click();
  await expect.poll(() => video.evaluate((one: HTMLVideoElement) => one.currentTime)).toBeGreaterThan(0.3);
  await card.getByRole("button", { name: "Pause the video" }).click();

  expect(await violations(page)).toEqual([]);
  const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
  expect(download.suggestedFilename()).toMatch(/^sands-of-dominion-day-\d+\.mp4$/);
  const file = readFileSync(await download.path());
  expect(file.toString("latin1", 4, 8)).toBe("ftyp");
  const loudest = await video.evaluate(async (one: HTMLVideoElement) => {
    const sound = await new OfflineAudioContext(2, 48_000, 48_000).decodeAudioData(await (await fetch(one.src)).arrayBuffer());
    return { seconds: Math.round(sound.duration), peak: sound.getChannelData(0).reduce((most, value) => Math.max(most, Math.abs(value)), 0) };
  });
  expect(loudest.seconds).toBe(30);
  expect(loudest.peak).toBeGreaterThan(0.2);
  expect(errors).toEqual([]);
});

test("making the video can be stopped, and the match looked at meanwhile", async ({ page }) => {
  const errors = await lose(page, "ar");
  const card = page.getByRole("region", { name: "أفضل لحظاتك" });
  await card.getByRole("button", { name: "اصنع الفيديو" }).click();
  await expect(card.locator("canvas")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sod.world.resting)).toBe(true);
  expect(await violations(page)).toEqual([]);
  await page.getByRole("button", { name: "ألقِ نظرة" }).click();
  await expect.poll(() => page.evaluate(() => window.sod.world.resting)).toBe(false);
  expect(errors).toEqual([]);
});
