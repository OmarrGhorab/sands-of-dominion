import { expect, test, type Page } from "@playwright/test";
import type { CastleDraft } from "../src/challenge/draft";
import { look, open, tile } from "./driver";

/** Where the yard of a castle begins. */
const YARD = 33;
const SMALL = "/?sharpness=0.1";

/** What the builder's plan holds, and what stands in the world that shows it. */
const castle = (page: Page) => page.evaluate(() => {
  const { hud } = window.sod;
  const { buildings, men } = (hud as unknown as { draft: CastleDraft }).draft.plan.value;
  return { buildings: buildings.length, men: men.length, high: men.filter((man) => man[3] === 1).length, standing: hud.model.buildings(() => true).length, people: hud.model.units(() => true).length };
});
/** Waits for a world. On a slow machine the one before is still there for a while, so it matters whether this one is for building. */
async function shown(page: Page, where: "builder" | "match"): Promise<void> {
  await page.waitForFunction((builds) => window.sod && "draft" in window.sod.hud === builds && !window.sod.world.loading && window.sod.hud.model.view !== undefined, where === "builder", { timeout: 45_000 });
  await expect(page.locator(".sod-loading")).toHaveCount(0);
}
async function stroke(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const [a, b] = [await tile(page, YARD + from[0], YARD + from[1]), await tile(page, YARD + to[0], YARD + to[1])];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

// Two worlds are loaded after the first, and an attack is fought to its end.
test.setTimeout(240_000);
test("a castle is built, tried by the lords, attacked and sent to somebody else", async ({ page, context }) => {
  const errors = await open(page, SMALL);
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  await button("Siege my castle").click();
  await button("New castle").click();
  await page.getByLabel("Name of the castle").fill("Gate of Winds");
  await button("Build").click();
  await shown(page, "builder");
  await expect.poll(async () => (await castle(page)).standing).toBeGreaterThan(40);
  const before = await castle(page);
  expect(before.standing).toBe(before.buildings);
  expect(before.people).toBe(before.men);

  // A second wall in front of the first, with a man on it.
  await look(page, 48, 44);
  await button(/^Sandstone wall/).click();
  await stroke(page, [9, 3], [18, 3]);
  await expect.poll(async () => (await castle(page)).standing).toBe(before.buildings + 10);
  await page.getByRole("tab", { name: "Garrison" }).click();
  await button(/^Archer/).click();
  await stroke(page, [10, 1], [10, 1]);
  await expect.poll(async () => (await castle(page)).people).toBe(before.men + 1);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect.poll(() => castle(page)).toEqual(before);
  await button("Redo").click();
  await expect.poll(async () => (await castle(page)).standing).toBe(before.buildings + 10);

  // The lords come from every side. A cell of the table shows how one of them did.
  await button("Test").click();
  const trial = page.getByRole("dialog");
  await expect(trial.getByRole("status")).toContainText(/Fell in \d+ of 12 attacks|Nobody took it/, { timeout: 60_000 });
  await trial.getByRole("button", { name: /Watch this attack/ }).first().click();
  await expect(page.locator(".sod-goal")).toContainText("The castle has to stand for", { timeout: 45_000 });
  await page.keyboard.press("Escape");
  await button("Leave match").click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Leave match", exact: true }).click();
  await shown(page, "builder");
  await expect.poll(async () => (await castle(page)).standing).toBe(before.buildings + 10);

  // The player leads the army against it.
  await button("Attack it yourself").click();
  const attack = page.getByRole("dialog", { name: "Gate of Winds" });
  await attack.getByRole("radio", { name: "East" }).click();
  await attack.getByRole("button", { name: "Attack", exact: true }).click();
  await shown(page, "match");
  await expect(page.locator(".sod-goal")).toContainText(/Take the keep within .9:\d\d/);
  await expect(button("Inventory")).toHaveCount(0);
  await page.evaluate(() => { window.sod.match.setSpeed(40); void window.sod.match.send([30, 2, 0, 0, 0, 0]); });
  const results = page.getByRole("dialog", { name: /Victory|Defeat/ });
  await expect(results).toContainText(/Gate of Winds (fell after .\d+:\d\d|still stands)/, { timeout: 90_000 });
  await results.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Gate of Winds" })).toBeVisible();
  await page.keyboard.press("Escape");

  // The link holds the whole castle, garrison and all.
  await button("Share").click();
  const field = page.getByRole("dialog", { name: "Share Gate of Winds" }).getByLabel("Link");
  await expect(field).toHaveValue(/#castle=~/);
  const friend = await context.newPage();
  await friend.goto(await field.inputValue());
  await expect(friend.getByRole("dialog", { name: "Gate of Winds" }).getByRole("button", { name: "Attack", exact: true })).toBeEnabled();
  await friend.close();
  expect(errors).toEqual([]);
});
