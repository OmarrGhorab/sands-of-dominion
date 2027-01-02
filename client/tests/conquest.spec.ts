import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { War } from "../src/conquest/war";
import { CONQUEST, REGIONS } from "../src/generated/conquest";
import { PERSONALITIES, UNITS } from "../src/generated/data";
import { Command, ConquestOrder } from "../src/generated/interface";

/** The war for Arabia in the real game: from the map into a battle and back. Only the time in between is shortened. */
const wasm = new WebAssembly.Module(readFileSync(new URL("../../build/sod.wasm", import.meta.url)));
const region = (key: string): number => REGIONS.findIndex((def) => def.key === key);
const home = region(CONQUEST.home), next = region("tihama");
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const castle = (page: Page, name: string) => page.locator(".sod-war-place").filter({ hasText: name });

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(() => { localStorage.setItem("sod.settings", JSON.stringify({ quality: "low", language: "en", autosave: false })); });
  await page.goto("/?sharpness=0.25");
  await expect(button(page, "Conquer Arabia")).toBeVisible();
  return errors;
}
/** Puts a war where the browser keeps it, and opens the map. */
async function bring(page: Page, war: War): Promise<void> {
  // The menu lists the saves, and with that the store is there.
  await page.waitForFunction(async () => (await indexedDB.databases()).some(({ name }) => name === "sands-of-dominion"));
  await page.evaluate((bytes) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("sands-of-dominion");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const transaction = request.result.transaction("conquest", "readwrite");
      transaction.objectStore("conquest").put({ id: "test", bytes: Uint8Array.from(bytes) }, "war");
      transaction.oncomplete = () => { request.result.close(); resolve(); };
    };
  }), [...war.save()]);
  await button(page, "Conquer Arabia").click();
}
async function lead(page: Page): Promise<void> {
  await button(page, "Lead the battle").click();
  await page.waitForFunction(() => window.sod && !window.sod.world.loading && window.sod.match.tick > 5, undefined, { timeout: 60_000 });
}

test("an army marches, its battle is won, and the castle comes back with its damage", async ({ page }) => {
  const errors = await open(page);
  await button(page, "Conquer Arabia").click();
  await page.getByRole("combobox", { name: "Strength of the lords" }).click();
  await page.getByRole("option", { name: "Beginner" }).click();
  await button(page, "Begin the war").click();
  await expect(page.getByText("1 of 12 regions")).toBeVisible();

  const gold = page.locator(".sod-war-facts li").nth(1).locator("strong");
  await expect(gold).toHaveText("700");
  await button(page, /^Recruit 5 Archer/).click();
  await expect(gold).not.toHaveText("700");
  await expect(page.locator(".sod-troops li").filter({ hasText: /^Archer/ })).toContainText("5 resting");

  await button(page, "Send an army").click();
  await castle(page, "Tihama").click();
  await button(page, "Attack Tihama").click();
  await expect(page.getByRole("dialog")).toContainText("An easy victory.");
  await lead(page);
  await expect(page.locator(".sod-goal")).toContainText("Bring down the keep of");
  // A commander plays for the person from here.
  expect(await page.evaluate((words) => window.sod.match.send(words), [Command.autopilot, PERSONALITIES.indexOf("iron_regent") + 1, 5, 0, 0, 0])).toBe(0);
  await page.evaluate(() => window.sod.match.setSpeed(40));
  await expect(page.getByRole("dialog")).toContainText("Tihama is yours", { timeout: 90_000 });
  await expect(button(page, "Start over")).toHaveCount(0);
  await button(page, "Back to the map").click();

  await expect(page.getByText("2 of 12 regions")).toBeVisible();
  await expect(page.getByRole("log")).toContainText("You took Tihama from");
  await expect(castle(page, "Tihama")).toHaveAccessibleName(/held by You, soldiers: [1-9]\d*, castle at \S*\d\d%/);
  await expect(page.locator(".sod-plan .is-keep")).toHaveAttribute("style", /--whole: ?25%/);
  await button(page, /^Repair/).click();
  await expect(page.locator(".sod-plan .is-keep")).toHaveAttribute("style", /--whole: ?100%/);

  await button(page, "End turn").click();
  await page.reload();
  await button(page, "Conquer Arabia").click();
  await expect(page.locator(".sod-war-facts")).toContainText(/Turn [12]/);
  await expect(page.locator(".sod-plan .is-keep")).toBeVisible();
  expect(errors).toEqual([]);
});

test("whoever is attacked can't leave the field for a victory, and may leave it to the commander", async ({ page }) => {
  const errors = await open(page);
  // Lords who hate the person do not wait for long. Which war is the first with an attack depends on every rule.
  let war = await War.create(wasm, 1, 5, [100, 100, 100, 100, 100, 100]);
  for (let seed = 2; seed < 20 && !war.view().march; seed++) {
    war = await War.create(wasm, seed, 5, [100, 100, 100, 100, 100, 100]);
    for (let turn = 0; turn < 30 && !war.view().march; turn++) war.command(ConquestOrder.endTurn);
  }
  expect(war.view().march).toMatchObject({ to: home });
  await bring(page, war);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Yanbu is under attack");
  await expect(button(page, "Turn back")).toHaveCount(0);
  await lead(page);
  await expect(page.locator(".sod-goal")).toContainText("Hold the keep until the army of");
  await page.keyboard.press("Escape");
  await expect(button(page, "Give up the siege")).toHaveCount(0);
  await button(page, "Back to the map").click();
  await dialog.last().getByRole("button", { name: "Back to the map" }).click();
  // The army still stands before the walls.
  await expect(dialog).toContainText("Yanbu is under attack");
  await button(page, "Leave it to the commander").click();
  await expect(page.getByText(/took Yanbu from you|attacked Yanbu in vain|Your last castle has fallen/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("a siege that is given up brings most of the army home", async ({ page }) => {
  const errors = await open(page);
  const war = await War.create(wasm, 4, 1, [0, 0, 0, 0, 0, 0]);
  expect(war.march(home, next, UNITS.map((_, kind) => war.view().regions[home]!.ready[kind]!))).toBe(0);
  await bring(page, war);
  await lead(page);
  await page.keyboard.press("Escape");
  await button(page, "Give up the siege").click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Give up the siege" }).click();
  await expect(page.getByRole("log")).toContainText("Your attack on Tihama failed.");
  await expect(castle(page, "Yanbu")).toHaveAccessibleName(/soldiers: (2\d|3[0-4]),/);
  await expect(castle(page, "Tihama")).not.toHaveAccessibleName(/held by You/);
  expect(errors).toEqual([]);
});
