import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

/** Two players, each in a browser of their own, and the real server: `server/scripts/play-test.sh` starts it. */
test.skip(!process.env["SOD_SERVER"], "needs the server");

const suffix = Date.now().toString(36).slice(-5);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const match = (page: Page) => page.evaluate(() => { const { model } = window.sod.hud; return { viewer: model.viewer, tick: model.view?.tick ?? 0 }; });

const contexts: BrowserContext[] = [];
// A page left open keeps drawing its world and slows the next test down.
test.afterEach(async () => { await Promise.all(contexts.splice(0).map((context) => context.close())); });

async function arrive(browser: Browser, name: string, errors: string[], registers = false): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1100, height: 660 } });
  contexts.push(context);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
  page.on("console", (message) => { if (message.type() === "error") errors.push(`${name}: ${message.text()}`); });
  await page.addInitScript(() => { localStorage.setItem("sod.settings", JSON.stringify({ quality: "low", language: "en" })); });
  await page.goto("/?sharpness=0.25");
  await button(page, "Multiplayer").click();
  await page.getByRole("radio", { name: registers ? "Create account" : "Play as guest" }).click();
  await page.getByLabel("Player name").fill(name);
  if (registers) await page.getByLabel("Password").fill("four camels in the rain");
  await page.keyboard.press("Enter");
  await expect(button(page, "Create room")).toBeVisible();
  return page;
}

test("two players meet, play, pause, chat, and watch the match again", async ({ browser }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  const [host, rival] = await Promise.all([arrive(browser, `Amira${suffix}`, errors), arrive(browser, `Nura${suffix}`, errors)]);

  await button(host, "Create room").click();
  await host.getByRole("dialog").last().getByRole("button", { name: "Create room", exact: true }).click();
  const code = await host.locator(".sod-code").innerText();
  await rival.getByPlaceholder("Code").fill(code);
  await rival.keyboard.press("Enter");
  await button(rival, "I'm ready").click();
  await button(host, "Start match").click();

  for (const page of [host, rival]) await page.waitForFunction(() => (window.sod?.hud.model.view?.tick ?? 0) > 20, undefined, { timeout: 90_000 });
  expect([(await match(host)).viewer, (await match(rival)).viewer].sort()).toEqual([0, 1]);

  await host.getByRole("button", { name: /^Chat/ }).click();
  await host.getByPlaceholder("Write a message").fill("salam");
  await host.keyboard.press("Enter");
  await rival.getByRole("button", { name: /^Chat/ }).click();
  await expect(rival.locator(".sod-chat-list")).toContainText("salam");

  // One vote only asks. With both, time stands still until both want to go on.
  await host.locator(".sod-topbar").click({ position: { x: 5, y: 5 } });
  await host.keyboard.press("Escape");
  await button(host, "Ask for a pause").click();
  await button(rival, "Ask for a pause").click();
  await expect(rival.locator(".sod-status")).toContainText("The match is paused");
  const still = (await match(rival)).tick;
  await button(host, "Go on").click();
  await button(rival, "Go on").click();
  await expect.poll(async () => (await match(rival)).tick).toBeGreaterThan(still + 40);

  await rival.keyboard.press("Escape");
  await button(rival, "Surrender").click();
  await rival.getByRole("dialog").last().getByRole("button", { name: "Surrender", exact: true }).click();
  await expect(host.getByRole("dialog", { name: "Victory" })).toBeVisible();
  await expect(rival.getByRole("dialog", { name: "Defeat" })).toBeVisible();

  await button(host, "Main menu").click();
  await button(host, "Leave room").click();
  await host.getByRole("tab", { name: "Past matches" }).click();
  await button(host, "Watch the replay").click();
  await host.waitForFunction(() => window.sod?.hud.model.spectating && (window.sod.hud.model.view?.tick ?? 0) > 10, undefined, { timeout: 60_000 });
  await host.getByRole("slider", { name: "Moment of the match" }).press("End");
  await expect(host.getByRole("dialog", { name: "The match is over" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a ranked duel brings a rating and leads to the next one", async ({ browser }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  const [one, other] = await Promise.all([arrive(browser, `Zahra${suffix}`, errors, true), arrive(browser, `Idris${suffix}`, errors, true)]);
  for (const page of [one, other]) await page.locator(".sod-play-card").first().getByRole("button", { name: "Ranked" }).click();
  for (const page of [one, other]) await page.waitForFunction(() => (window.sod?.hud.model.view?.tick ?? 0) > 20, undefined, { timeout: 90_000 });
  await other.keyboard.press("Escape");
  await button(other, "Surrender").click();
  await other.getByRole("dialog").last().getByRole("button", { name: "Surrender", exact: true }).click();
  const [won, lost] = [one.getByRole("dialog", { name: "Victory" }), other.getByRole("dialog", { name: "Defeat" })];
  for (const over of [won, lost]) await expect(over.locator(".sod-rewards")).toContainText("1 of 5 placement matches");
  await expect(won.locator(".sod-rewards .is-good")).toContainText("+");
  await expect(lost.locator(".sod-rewards .is-bad")).toContainText("-");
  await expect(won.locator(".sod-rewards")).toContainText("Achievement: First Victory");
  await button(one, "Play again").click();
  await expect(one.locator(".sod-seeking")).toContainText("Looking for an opponent");
  await button(one, "Stop searching").click();
  await expect(one.locator(".sod-play-card").first()).toContainText("1 of 5 placement matches");
  await one.getByRole("tab", { name: "Past matches" }).click();
  await expect(one.locator(".sod-results")).toContainText(`Idris${suffix}`);
  expect(errors).toEqual([]);
});

test("a friend watches a castle hold out against the raiders", async ({ browser }) => {
  const errors: string[] = [];
  const [host, friend] = await Promise.all([arrive(browser, `Salma${suffix}`, errors), arrive(browser, `Tariq${suffix}`, errors)]);
  await button(host, "Create room").click();
  await host.getByRole("dialog").last().getByRole("button", { name: "Create room", exact: true }).click();
  await host.getByRole("combobox", { name: "Place 2" }).click();
  await host.getByRole("option", { name: "The Raiders" }).click();
  await button(host, "Start match").click();
  await host.waitForFunction(() => (window.sod?.hud.model.view?.tick ?? 0) > 20, undefined, { timeout: 60_000 });
  await expect(host.locator(".sod-goal")).toContainText("Beat back every raid");

  await friend.getByRole("checkbox", { name: "Only rooms I can join" }).click();
  await friend.getByRole("listitem").filter({ hasText: `Salma${suffix}` }).getByRole("button", { name: "Watch" }).click();
  await friend.waitForFunction(() => window.sod?.hud.model.spectating && (window.sod.hud.model.view?.tick ?? 0) > 20, undefined, { timeout: 60_000 });
  // Watching shows every realm and commands none.
  await expect(friend.locator(".sod-center")).toContainText("Select a unit or a building to look at it.");
  await expect(friend.locator(".sod-cards")).toHaveCount(0);
  const seen = (await match(friend)).tick;
  await expect.poll(async () => (await match(friend)).tick).toBeGreaterThan(seen + 20);
  expect(errors).toEqual([]);
});

test("a map is shared and played by somebody else", async ({ browser }) => {
  const errors: string[] = [];
  const title = `Oasis ${suffix}`;
  const author = await arrive(browser, `Karim${suffix}`, errors, true);
  await button(author, "Close").click();
  await button(author, "Map editor").click();
  await button(author, "New map").click();
  await button(author, "Open the editor").click();
  await author.waitForFunction(() => window.sod && !window.sod.world.loading && window.sod.hud.model.view !== undefined, undefined, { timeout: 60_000 });
  await button(author, "Name and goals").click();
  await author.getByLabel("Name", { exact: true }).fill(title);
  await button(author, "Done").click();
  await button(author, "Save").click();
  await button(author, "Leave").click();
  await button(author, "Share with everyone").click();
  await expect(button(author, "Shared")).toBeVisible();

  const player = await arrive(browser, `Layla${suffix}`, errors);
  await button(player, "Close").click();
  await button(player, "Map editor").click();
  await player.getByRole("tab", { name: "Shared maps" }).click();
  await player.getByRole("listitem").filter({ hasText: title }).getByRole("button", { name: "Play", exact: true }).click();
  await player.waitForFunction(() => (window.sod?.match.tick ?? 0) > 5, undefined, { timeout: 60_000 });
  expect(errors).toEqual([]);
});
