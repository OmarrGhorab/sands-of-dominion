import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { REGIONS } from "../src/generated/conquest";
import { BUILDINGS, GOODS, PERSONALITIES, SPIES, UNITS, WEATHER_EFFECTS } from "../src/generated/data";
import { Command, EventKind, Fate, NEUTRAL, SpyAction, SpyNews, SpyTask, Way, WEATHER } from "../src/generated/interface";
import { RANKED, type BannerKey } from "../src/generated/progression";
import { Localization, type Language, type MessageKey } from "../src/localization";
import { SPEECH } from "../src/localization/speech";
import { PALETTES, type SettingsStore } from "../src/ui/settings";
import { signal } from "@preact/signals";
import type { FixtureMatch } from "./match";
import type { FixtureOnline } from "./online";
import type { Stage } from "./stage";
import type { SaveStore } from "../src/saves/store";
import type { HudHandle } from "../src/ui";

declare global { interface Window { workbench: { match: FixtureMatch; stage: Stage; hud: HudHandle; online: FixtureOnline; services: { settings: SettingsStore }; saves: SaveStore } } }

/** Every test runs in both languages and fails on any page error. */
const test = base.extend<{ text: Localization; open: (query: string) => Promise<void> }>({
  text: async ({}, use, info) => use(new Localization(signal(info.project.name as Language))),
  open: async ({ page }, use, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await use(async (query) => { await page.goto(`/dev/interface.html?fresh&still&state=quiet&language=${info.project.name}&${query}`); await page.evaluate(() => document.fonts.ready); });
    expect(errors).toEqual([]);
  },
});
const button = (page: Page | Locator, name: string) => page.getByRole("button", { name, exact: true });
/** Its name ends with the number of offers waiting inside. */
const bagButton = (page: Page, text: Localization) => page.getByRole("button", { name: new RegExp(`^${text.t("action.inventory")}`) });
const sent = (page: Page): Promise<number[][]> => page.evaluate(() => window.workbench.match.sent);
/** Screen position of an own unit of a kind. */
const unitAt = (page: Page, kind: number): Promise<{ x: number; y: number }> => page.evaluate((wanted) => {
  const { hud, stage } = window.workbench;
  const unit = hud.model.units((k, owner) => k === wanted && owner === 0)[0]!;
  const { x, y } = stage.place(unit.x, unit.y);
  return { x, y: y - 7 };
}, kind);
const select = (page: Page, key: string): Promise<void> => page.evaluate((kind) => {
  const { hud } = window.workbench;
  hud.model.select([], hud.model.buildings((k, owner) => k === kind && owner === 0)[0]!.id);
}, BUILDINGS.findIndex((def) => def.key === key));

test("starts a skirmish from the menu and returns", async ({ page, open, text }) => {
  await open("screen=main");
  await expect(page.locator("html")).toHaveAttribute("lang", text.language.value);
  await expect(page.locator("#interface")).toHaveAttribute("dir", text.direction.value);
  await button(page, text.t("main.skirmish")).click();
  await page.getByRole("radio", { name: text.t("map.oasis") }).click();
  await button(page, text.t("skirmish.add")).click();
  await expect(page.locator(".sod-opponent")).toHaveCount(2);
  await page.locator(".sod-opponent").first().getByRole("button", { name: /./ }).last().click();
  await expect(page.locator(".sod-opponent")).toHaveCount(1);
  await button(page, text.t("skirmish.start")).click();
  await expect(page.locator(".sod-map")).toBeVisible();
  await page.keyboard.press("Escape");
  await button(page, text.t("menu.quit")).click();
  await page.getByRole("dialog").last().locator(".sod-danger, .is-danger").last().click();
  await expect(page.locator(".sod-main")).toBeVisible();
});

test("places buildings and explains what is missing", async ({ page, open, text }) => {
  await open("screen=hud");
  const card = (key: string) => page.locator(".sod-card", { hasText: text.building(BUILDINGS.findIndex((def) => def.key === key)) }).first();
  const bag = page.getByRole("dialog", { name: text.t("action.inventory") });
  await page.keyboard.press("Tab");
  await expect(bag).toBeVisible();
  await page.getByRole("tab", { name: text.t("category.industry") }).click();
  await card("warehouse").click();
  // Whatever is picked leaves the bag, and the world is in sight again.
  await expect(bag).toHaveCount(0);
  await page.mouse.move(520, 330);
  await expect(page.locator(".sod-banner")).toBeVisible();
  await page.mouse.click(520, 330);
  // The tile, not only the order: the ground right beside it is taken, and there the ghost would rightly stay in hand.
  await expect.poll(async () => (await sent(page)).find((words) => words[0] === Command.build)?.slice(2, 4)).toEqual([41, 52]);
  await bagButton(page, text).click();
  await page.getByRole("tab", { name: text.t("category.castle") }).click();
  await card("great_tower").hover();
  await expect(page.getByRole("tooltip")).toContainText("20");
  await card("great_tower").click({ force: true }); // Locked cards stay focusable but are marked disabled.
  await expect(bag).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(bag).toHaveCount(0);
  await expect(page.locator(".sod-banner")).toHaveCount(0);
});

test("leaves the world free, and says only what runs short", async ({ page, open, text }) => {
  await open("screen=hud");
  for (const gone of [".sod-context", ".sod-bag", ".sod-resource"]) await expect(page.locator(gone)).toHaveCount(0);
  // Everything that stays must leave at least nine tenths of the screen to the world.
  const covered = await page.evaluate(() => [...document.querySelectorAll(".sod-start > *, .sod-end > *, .sod-pocket > *, .sod-bottom > *")].reduce((sum, node) => { const { width, height } = node.getBoundingClientRect(); return sum + width * height; }, 0) / (innerWidth * innerHeight));
  expect(covered).toBeLessThan(0.1);
  await page.evaluate(() => window.workbench.match.spend("water", 405));
  await expect(page.locator(".sod-resource")).toContainText(text.good(GOODS.findIndex((good) => good.key === "water")));
  await page.locator(".sod-resource").click();
  await expect(page.getByRole("tab", { name: text.t("panel.goods") })).toHaveAttribute("aria-selected", "true");
});

test("marks a fight on the map, and leads to it", async ({ page, open, text }) => {
  await open("screen=hud");
  const beacon = button(page, text.t("beacon.go", { name: text.t("event.battle") }));
  // The lumber camp is on fire from the start.
  await expect(page.locator(".sod-minimap.is-alarmed .sod-mark.is-danger")).toHaveCount(1);
  await expect(beacon).toHaveCount(0);
  await page.evaluate((kind) => window.workbench.match.raise(kind, 14, 84), EventKind.underAttack);
  await expect(page.locator(".sod-mark.is-danger")).toHaveCount(2);
  await beacon.click();
  // In sight, the world itself shows it.
  await expect(beacon).toBeHidden();
  const { x, y } = await page.evaluate(() => { const { x, y } = window.workbench.stage.camera; return { x, y }; });
  expect(Math.hypot(x / 1024 - 14, y / 1024 - 84)).toBeLessThan(1);
});

test("draws the whole map again in other colors", async ({ page, open }) => {
  await open("screen=hud");
  /** How much of the lower part of the map has the viewer's first red. */
  const lower = () => page.locator(".sod-minimap canvas").evaluate((node: HTMLCanvasElement) => {
    const { data } = node.getContext("2d")!.getImageData(0, node.height * 0.6, node.width, node.height * 0.4);
    let red = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! > 140 && data[i + 1]! < 60 && data[i + 2]! < 60) red++;
    return red;
  });
  await expect.poll(lower).toBeGreaterThan(20);
  await page.evaluate(() => window.workbench.services.settings.update({ colorblind: true }));
  await expect.poll(lower).toBeLessThan(5);
});

test("walks through the bag by keyboard", async ({ page, open, text }) => {
  await open("screen=hud");
  const tab = (key: MessageKey) => page.getByRole("tab", { name: text.t(key), exact: true });
  await page.keyboard.press("KeyB");
  await expect(tab("panel.build")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(tab("panel.build")).toBeFocused();
  await page.keyboard.press(text.direction.value === "rtl" ? "ArrowLeft" : "ArrowRight");
  await expect(tab("panel.military")).toBeFocused();
  // Inside, Tab moves on instead of closing.
  await page.keyboard.press("Tab");
  await expect(page.locator(".sod-bag")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sod-bag")).toHaveCount(0);
  // It opens where it was closed.
  await page.keyboard.press("KeyI");
  await expect(tab("panel.military")).toHaveAttribute("aria-selected", "true");
});

test("shows the fortress behind the menu, and a picture on every button", async ({ page, open }) => {
  await open("screen=main");
  await expect(page.locator(".sod-main nav .sod-icon:not(.sod-picture)")).toHaveCount(0);
  const pictures = page.locator(".sod-backdrop, .sod-main nav .sod-picture");
  await expect.poll(() => pictures.evaluateAll((all) => all.length > 6 && all.every((one) => (one as HTMLImageElement).naturalWidth > 0))).toBe(true);
});

test("shows pictures on the pause menu, the settings and the places to play together", async ({ page, open, text }) => {
  const shown = async (place: string, most: number): Promise<void> => {
    await expect(page.locator(`${place} .sod-icon:not(.sod-picture)`)).toHaveCount(0);
    await expect.poll(() => page.locator(`${place} .sod-picture`).evaluateAll((all) => all.filter((one) => (one as HTMLImageElement).naturalWidth > 0).length)).toBe(most);
  };
  await open("screen=hud");
  await page.keyboard.press("Escape");
  await shown(".sod-menu-list", 6);
  await open("screen=settings");
  await shown(".sod-tablist", 5);
  await open("screen=online&signedin");
  await shown(".sod-tablist", 5);
  await page.getByRole("tab", { name: text.t("board.title") }).click();
  await expect.poll(() => page.locator("img.sod-medal").evaluateAll((all) => all.length > 0 && all.every((one) => (one as HTMLImageElement).naturalWidth > 0))).toBe(true);
});

test("reaches the last button of the menu on a phone on its side", async ({ page, open, text }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open("screen=main");
  const last = button(page, text.t("main.credits"));
  await expect(last).not.toBeInViewport();
  await page.getByRole("navigation", { name: text.t("main.nav") }).hover({ position: { x: 40, y: 40 } });
  await page.mouse.wheel(0, 2000);
  await expect(last).toBeInViewport({ ratio: 1 });
});

test("shows a picture for everything in the bag", async ({ page, open, text }) => {
  await open("screen=hud");
  await page.keyboard.press("Tab");
  const pictures = page.locator(".sod-bag .sod-picture");
  for (const section of ["panel.build", "panel.goods", "panel.people", "panel.trade", "panel.research"] as const) {
    await page.getByRole("tab", { name: text.t(section), exact: true }).click();
    await expect.poll(() => pictures.evaluateAll((all) => all.length > 12 && all.every((one) => (one as HTMLImageElement).naturalWidth > 0))).toBe(true);
  }
});

test("selects and commands soldiers with mouse and keyboard", async ({ page, open, text }) => {
  await open("screen=hud");
  const spot = await unitAt(page, 2);
  await page.mouse.click(spot.x, spot.y);
  await expect(page.locator(".sod-details h3")).toHaveText(text.unit(2));
  await page.mouse.dblclick(spot.x, spot.y);
  await expect(page.locator(".sod-unit-card .sod-number")).toHaveText("12");
  // Seven orders and seven formations, each with its picture.
  await expect.poll(() => page.locator(".sod-command-row .sod-order").evaluateAll((all) => all.filter((one) => (one as HTMLImageElement).naturalWidth > 0).length)).toBe(14);
  await page.mouse.click(620, 300, { button: "right" });
  await page.keyboard.press("KeyF");
  await expect(page.locator(".sod-banner")).toBeVisible();
  await page.mouse.click(640, 320);
  await page.keyboard.press("KeyH");
  await page.keyboard.press("KeyU");
  await expect.poll(async () => (await sent(page)).at(-1)?.slice(0, 1)).toEqual([Command.move]);
  await page.keyboard.press("Control+Digit3");
  await page.keyboard.press("Escape");
  await expect(page.locator(".sod-unit-card")).toHaveCount(0);
  await page.keyboard.press("Digit3");
  await expect(page.locator(".sod-unit-card .sod-number")).toHaveText("12");
  const orders = (await sent(page)).map((words) => words[0]);
  for (const command of [Command.attackMove, Command.hold]) expect(orders).toContain(command);
});

test("keeps the order bar free when something is reported", async ({ page, open }) => {
  await open("screen=hud");
  const overlap = (): Promise<number> => page.evaluate(() => {
    const [bar, notices] = [".sod-context", ".sod-toasts"].map((one) => document.querySelector(one)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    return Math.min(bar.right, notices.right) > Math.max(bar.left, notices.left) ? notices.bottom - bar.top : 0;
  });
  await page.evaluate((kind) => { const { hud: { model }, match } = window.workbench; model.select(model.ownArmy().map(({ id }) => id)); match.raise(kind, 14, 84); }, EventKind.underAttack);
  await expect(page.locator(".sod-toasts .sod-toast")).not.toHaveCount(0);
  for (const width of [950, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: Math.round(width * 9 / 16) });
    await expect.poll(overlap, String(width)).toBeLessThanOrEqual(0);
  }
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => innerHeight - document.querySelector(".sod-toasts")!.getBoundingClientRect().bottom)).toBeLessThan(20);
});

test("counts down to the night, and lights torches only in a match that has one", async ({ page, open, text }) => {
  await open("screen=hud");
  const day = page.locator(".sod-day");
  const torches = button(page, text.t("action.torches"));
  await page.evaluate(() => { const { model } = window.workbench.hud; model.select(model.ownArmy().map((unit) => unit.id)); });
  await expect(page.locator(".sod-command-row").first()).toBeVisible();
  await expect(torches).toHaveCount(0);
  await expect(day.locator(".sod-turn")).toHaveCount(0);

  await page.evaluate(() => window.workbench.match.darken(0, 75));
  await expect(day).toHaveClass(/is-sunlit/);
  await expect(day.locator(".sod-turn")).toContainText(text.t("time.dusk"));
  await expect(torches).toHaveAttribute("aria-pressed", "false");
  await torches.click();
  await expect(torches).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("KeyL");
  await expect(torches).toHaveAttribute("aria-pressed", "false");
  expect((await sent(page)).filter(([command]) => command === Command.torches).map(([, lit]) => lit)).toEqual([1, 0]);

  await page.evaluate(({ nightfall, nobody }) => { const { match } = window.workbench; match.darken(255, 110); match.raise(nightfall, 0, 0, 0, 0, nobody); }, { nightfall: EventKind.nightfall, nobody: NEUTRAL });
  await expect(day).toHaveClass(/is-night/);
  await expect(page.locator(".sod-toast")).toContainText(text.t("event.nightfall"));
  await day.hover();
  await expect(page.getByRole("tooltip")).toContainText(text.t("time.night.info"));
});

test("recruits, sets taxes and closes the gate", async ({ page, open, text }) => {
  await open("screen=hud");
  await page.keyboard.press("F2");
  const range = page.locator(".sod-recruits").nth(1);
  await range.locator(".sod-card").first().click();
  await expect(range.locator(".sod-queue")).toBeVisible();
  await page.keyboard.press("Escape");
  await select(page, "barracks");
  await page.locator(".sod-card.is-recruit").first().click();
  await expect(page.locator(".sod-queue")).toBeVisible();
  await select(page, "keep");
  await page.locator(".sod-selection").getByRole("radio", { name: text.t("tax.4") }).click();
  await select(page, "gatehouse");
  await button(page, text.t("building.closeGate")).click();
  await expect(button(page, text.t("building.openGate"))).toBeVisible();
  const words = await sent(page);
  expect(words.map((one) => one[0])).toEqual([Command.recruit, Command.recruit, Command.setTax, Command.toggleGate]);
  expect(words[2]![1]).toBe(4);
});

test("opens every section by key and trades", async ({ page, open, text }) => {
  await open("screen=hud");
  for (const [key, title] of [["F2", "panel.military"], ["F3", "panel.diplomacy"], ["F4", "panel.research"], ["KeyO", "panel.objectives"], ["F1", "panel.goods"]] as const) {
    await page.keyboard.press(key);
    await expect(page.getByRole("tab", { name: text.t(title), exact: true })).toHaveAttribute("aria-selected", "true");
  }
  await page.getByRole("tab", { name: text.t("panel.trade") }).click();
  await button(page, text.t("trade.buy")).or(page.locator(".sod-trade li").first().getByRole("button").last()).first().click();
  expect((await sent(page)).at(-1)![0]).toBe(Command.trade);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("hires a spy, gives the sign and sends a caught one back with a lie", async ({ page, open, text }) => {
  await open("screen=hud");
  // An offer of an alliance, a spy at a gate and a spy in the dungeon.
  await expect(bagButton(page, text)).toContainText(text.number(3));
  await page.keyboard.press("Tab");
  await page.getByRole("tab", { name: text.t("panel.spies") }).click();
  const [gate, other] = [page.locator(".sod-rival").nth(0), page.locator(".sod-rival").nth(1)];
  await expect(page.locator(".sod-rival")).toHaveCount(2);
  await expect(gate).toContainText(text.t("spies.report.you"));
  await gate.getByRole("button", { name: text.t("spies.sign"), exact: true }).click();
  await expect(gate.getByRole("button", { name: text.t("spies.wait"), exact: true })).toBeVisible();
  await gate.getByRole("button", { name: text.t("spies.recall"), exact: true }).click();
  await expect(gate.getByRole("button")).toHaveCount(0);

  await expect(other).toContainText(text.t("spies.captive", { name: text.lord(2) }));
  await other.getByRole("button", { name: text.t("spies.weak"), exact: true }).click();
  await expect(other.locator(".sod-captive")).toHaveCount(0);
  // Nobody has seen a gate of that castle.
  await expect(other.getByRole("button", { name: text.t("spies.gate"), exact: true })).toHaveAttribute("aria-disabled", "true");
  await other.getByRole("button", { name: text.t("spies.plans"), exact: true }).click();
  await expect(other).toContainText(text.t("spies.road"));
  const watch = page.getByRole("switch", { name: text.t("spies.watch") });
  await watch.click();
  await expect(watch).toHaveAttribute("aria-checked", "true");
  expect((await audit(page)).violations).toEqual([]);
  expect((await sent(page)).map((words) => words.slice(0, 4))).toEqual([
    [Command.spy, SpyAction.sign, 1, 1], [Command.spy, SpyAction.recall, 1, 0], [Command.spy, SpyAction.judge, 2, Fate.sayWeak], [Command.spy, SpyAction.send, 2, SpyTask.plans], [Command.spy, SpyAction.watch, 1, 0],
  ]);
  await page.evaluate((gold) => window.workbench.match.spend("gold", gold), 2450 - SPIES.price[SpyTask.plans]!);
  await expect(page.locator(".sod-bag-stores")).toContainText(text.number(0));
});

test("tells of strangers and lets the guards seize a villager", async ({ page, open, text }) => {
  await open("screen=hud");
  const raise = (news: number, player: number): Promise<void> => page.evaluate(([kind, news, player]) => window.workbench.match.raise(kind!, 48, 48, player! << 8, news!), [EventKind.spy, news, player] as const);
  await raise(SpyNews.stranger, NEUTRAL);
  await raise(SpyNews.lost, 1);
  // Two pieces of news about spies are two notices.
  await expect(page.locator(".sod-toast")).toHaveCount(2);
  await expect(page.locator(".sod-toasts")).toContainText(text.t("event.spy.stranger"));
  await expect(page.locator(".sod-toasts")).toContainText(text.t("event.spy.lost", { name: text.lord(3) }));
  await page.evaluate((kind) => { const { model } = window.workbench.hud; model.select([model.units((one, owner) => one === kind && owner === 0)[0]!.id]); }, UNITS.findIndex((def) => def.key === "villager"));
  // Villagers take no orders.
  await expect(page.locator(".sod-command-row")).toHaveCount(0);
  await button(page, text.t("spies.seize")).click();
  expect((await sent(page)).at(-1)!.slice(0, 2)).toEqual([Command.spy, SpyAction.seize]);
  await expect(page.locator(".sod-toasts")).toContainText(text.t("event.spy.innocent"));
});

test("reaches every section of the bag on a phone on its side", async ({ page, open, text }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open("screen=hud");
  await bagButton(page, text).click();
  for (const title of ["panel.goods", "panel.spies", "panel.objectives"] as const) {
    await page.getByRole("tab", { name: text.t(title), exact: true }).click();
    await expect(page.getByRole("tab", { name: text.t(title), exact: true })).toHaveAttribute("aria-selected", "true");
  }
  // Nothing lies on top of the page.
  const box = (place: string) => page.locator(place).boundingBox().then((found) => found!);
  const [panel, ruler, stores] = [await box(".sod-bag .sod-tabpanel"), await box(".sod-bag-ruler"), await box(".sod-bag-stores")];
  for (const side of [ruler, stores]) expect(side.x + side.width <= panel.x || panel.x + panel.width <= side.x).toBe(true);
  expect(panel.height).toBeGreaterThan(250);
});

test("saves, renames, exports, deletes, imports and loads a game", async ({ page, open, text }) => {
  await open("screen=hud");
  await page.keyboard.press("Escape");
  await button(page, text.t("menu.save")).click();
  await page.locator(".sod-save-new input").fill("First keep");
  await page.keyboard.press("Enter");
  await expect(page.locator(".sod-save-list li")).toContainText("First keep");
  await open("screen=load");
  await expect(page.locator(".sod-save-list li")).toHaveCount(1);
  await button(page, text.t("saves.rename")).click();
  await page.locator(".sod-save-rename input").fill("Second keep");
  await page.keyboard.press("Enter");
  await expect(page.locator(".sod-save-list strong")).toHaveText("Second keep");
  const download = page.waitForEvent("download");
  await button(page, text.t("saves.export")).click();
  const file = await (await download).path();
  await button(page, text.t("saves.delete")).click();
  await button(page, text.t("saves.delete")).click();
  await expect(page.locator(".sod-save-list li")).toHaveCount(0);
  await page.locator("input[type=file]").setInputFiles(file);
  await expect(page.locator(".sod-save-list strong")).toHaveText("Second keep");
  await page.locator(".sod-save-list li .sod-primary").click();
  await expect(page.locator(".sod-map")).toBeVisible();
});

test("changes language, keys and sliders from the keyboard", async ({ page, open, text }) => {
  await open("screen=settings");
  await page.getByRole("tab", { name: text.t("settings.audio") }).focus();
  await page.keyboard.press("Enter");
  const slider = page.getByRole("slider").first();
  const before = Number(await slider.getAttribute("aria-valuenow"));
  await slider.focus();
  await page.keyboard.press(text.direction.value === "rtl" ? "ArrowRight" : "ArrowLeft");
  expect(Number(await slider.getAttribute("aria-valuenow"))).toBeLessThan(before);
  await page.getByRole("tab", { name: text.t("settings.controls") }).click();
  const key = page.locator(".sod-binding").first();
  await key.click();
  await page.keyboard.press("KeyJ");
  await expect(key).toContainText("J");
  await page.getByRole("tab", { name: text.t("settings.general") }).click();
  const other = text.language.value === "en" ? "ar" : "en";
  await page.getByRole("radio", { name: other === "ar" ? "العربية" : "English" }).click();
  await expect(page.locator("#interface")).toHaveAttribute("dir", other === "ar" ? "rtl" : "ltr");
});

test("recolors every screen at once", async ({ page, open, text }) => {
  await open("screen=settings");
  const color = () => page.locator(".sod-menu-item.is-primary, .sod-primary").first().evaluate((node) => getComputedStyle(node).backgroundColor);
  const seen = [await color()];
  for (const palette of ["olive", "turquoise"] as const) {
    await page.getByRole("radio", { name: text.t(`palette.${palette}`) }).click();
    await expect.poll(color).not.toBe(seen.at(-1));
    seen.push(await color());
  }
  expect(new Set(seen).size).toBe(PALETTES.length);
});

test("a player sets every detail of the picture alone", async ({ page, open, text }) => {
  await open("screen=settings");
  await page.getByRole("tab", { name: text.t("settings.graphics") }).click();
  await expect(page.getByRole("slider")).toHaveCount(0);
  await page.getByRole("radio", { name: text.t("quality.ultra") }).click();
  await page.getByRole("radio", { name: text.t("quality.custom") }).click();
  // The own choice starts from the level that was set before.
  const plants = page.getByRole("slider", { name: text.t("detail.plants") });
  await expect(plants).toHaveAttribute("aria-valuenow", "1.3");
  await plants.focus();
  await page.keyboard.press("Home");
  await page.getByRole("radiogroup", { name: text.t("detail.shadows") }).getByRole("radio", { name: text.t("quality.low") }).click();
  await page.getByRole("switch", { name: text.t("detail.full") }).click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("sod.settings")!).quality);
  expect(saved).toEqual({ sharpness: 2, shadows: 1024, particles: 1.5, plants: 0, simpler: 0.45 });
});

test("says who is about to win by land or by gold", async ({ page, open, text }) => {
  await open("screen=hud&skirmish");
  const claim = (words: number[]) => page.evaluate((all) => window.workbench.match.claim(all), words);
  await claim([3, 2, NEUTRAL, 0, 6000, 2450, NEUTRAL, 0]);
  const goal = page.locator(".sod-goal");
  await expect(goal).toContainText(text.t("objective.defeat", { name: text.lord(3) }));
  await claim([3, 2, 1, 100_000, 6000, 2450, NEUTRAL, 0]);
  await expect(goal).toContainText(text.lord(3));
  await expect(goal).toHaveClass(/is-last/);
  await page.evaluate(([kind, way]) => window.workbench.match.raise(kind!, 0, 0, way, 3600, 1), [EventKind.claim, Way.land]);
  await expect(page.locator(".sod-toasts")).toContainText(text.t("event.land", { name: text.lord(3), time: text.duration(180) }));
  await goal.click();
  const ways = page.locator(".sod-goals").last().locator("li");
  await expect(ways).toHaveCount(2);
  await expect(ways.last()).toContainText(text.t("resource.of", { have: 2450, limit: 6000 }));
  // Away from the stores, which explain themselves under the pointer.
  await page.mouse.move(640, 600);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  expect((await audit(page)).violations).toEqual([]);
  await page.evaluate(() => window.workbench.match.finish(1));
  await expect(page.locator(".sod-results-lead")).toHaveText(text.t("results.claim.lost"));
  // What nobody told the player is not a zero.
  const rivals = page.locator(".sod-results tbody tr:not(.is-me)");
  for (const rival of await rivals.all()) await expect(rival.locator("td").filter({ hasText: /^–$/ })).toHaveCount(5);
  await expect(page.locator(".sod-results .is-me")).toContainText("64");
});

test("warns of weather that decides battles, and explains it", async ({ page, open, text }) => {
  await open("screen=hud&skirmish");
  const turn = (...words: [weather: number, next?: number, seconds?: number]) => page.evaluate((all) => window.workbench.match.turn(...all), words);
  const [clear, storm, drought] = (["clear", "sandstorm", "drought"] as const).map((key) => WEATHER.indexOf(key)) as [number, number, number];
  const sky = page.locator(".sod-sky"), news = page.locator(".sod-toasts");
  await expect(sky).toHaveCount(0);
  await turn(clear, storm, 45);
  const name = text.t("weather.sandstorm");
  await expect(news).toContainText(text.t("weather.soon", { name, time: text.duration(45) }));
  await expect(news).toContainText(text.t("event.weather.sandstorm.soon"));
  await expect(sky).toContainText(name);
  await expect(sky).not.toHaveClass(/is-here/);
  await sky.hover();
  await expect(page.getByRole("tooltip")).toContainText(text.t("weather.sandstorm.info", { percent: WEATHER_EFFECTS.storm_sight_percent }));
  // Away from everything that explains itself under the pointer.
  await page.mouse.move(640, 600);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  expect((await audit(page)).violations).toEqual([]);
  await turn(storm);
  await expect(news).toContainText(text.t("event.weather.sandstorm.now"));
  await expect(sky).toHaveClass(/is-here/);
  expect((await audit(page)).violations).toEqual([]);
  await turn(drought, clear, 30);
  await expect(sky).toContainText(text.t("weather.drought"));
  await turn(clear);
  await expect(sky).toHaveCount(0);
});

test("ranks ten realms and counts down to the reckoning", async ({ page, open, text }) => {
  await open("screen=hud&reckoning");
  const standing = page.locator(".sod-goal");
  await expect(standing).toContainText(text.t("standing.place", { place: 2, count: 10 }));
  await standing.click();
  const table = page.locator(".is-ranking");
  await expect(page.getByRole("tab", { name: text.t("panel.standings") })).toHaveAttribute("aria-selected", "true");
  await expect(table.locator("li")).toHaveCount(10);
  await expect(table.locator("li").first()).toContainText(text.lord(3));
  await expect(table.locator("li").last()).toHaveClass(/is-defeated/);
  // No envoys here.
  await expect(table.getByRole("button", { name: text.t("diplomacy.peace") })).toHaveCount(0);
  await page.evaluate((kind) => window.workbench.match.raise(kind, 0, 0, 4, 0, 5), EventKind.playerDefeated);
  await expect(page.locator(".sod-toasts")).toContainText(text.t("event.broken", { name: text.lord(5), other: text.lord(4) }));
  await page.evaluate(() => window.workbench.match.fall(7));
  await expect(page.locator(".sod-results-lead")).toHaveText(text.t("results.place", { place: 7, count: 10 }));
  expect((await audit(page)).violations).toEqual([]);
});

test("opens a list above its window", async ({ page, open, text }) => {
  await open("screen=skirmish");
  await page.getByRole("combobox", { name: text.t("skirmish.lord") }).click();
  await page.getByRole("option", { name: text.lord(6) }).click();
  await expect(page.getByRole("combobox", { name: text.t("skirmish.lord") })).toContainText(text.lord(6));
});

test("signs in, opens a room, chats and starts an online match", async ({ page, open, text }) => {
  await open("screen=online");
  await page.getByLabel(text.t("online.name")).fill("Amira");
  await page.getByLabel(text.t("online.password")).fill("wrongpass");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel(text.t("online.password")).fill("correct horse");
  await page.keyboard.press("Enter");
  await button(page, text.t("room.create")).click();
  await page.getByRole("dialog").last().getByRole("button", { name: text.t("room.create"), exact: true }).last().click();
  await page.locator(".sod-chat-write input").fill("<b>salam</b>");
  await page.keyboard.press("Enter");
  await expect(page.locator(".sod-room-chat")).toContainText("<b>salam</b>");
  await page.evaluate(() => window.workbench.online.setComputer(1, { personality: 1, difficulty: 2 }));
  await page.locator(".sod-room-actions .sod-primary").click();
  await expect(page.locator(".sod-map")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator(".sod-bag")).toBeVisible();
  await expect(page.locator(".sod-speed")).toHaveCount(0);
});

test("shares a castle with a friend, and each of the two has a task", async ({ page, open, text }) => {
  await open("screen=online&signedin");
  await button(page, text.t("castle.found")).click();
  const start = button(page, text.t("room.start"));
  await expect(page.locator(".sod-seats .is-second")).toContainText(text.t("castle.waiting"));
  await expect(start).toHaveAttribute("aria-disabled", "true");
  await page.locator(".sod-invite").getByRole("button", { name: "Nura" }).click();
  await expect(page.locator(".sod-seats .is-second")).toContainText("Nura");
  await page.getByRole("radio", { name: text.t("office.vizier") }).click();
  await expect(page.locator(".sod-seats .is-second")).toContainText(text.t("office.general"));
  expect((await audit(page)).violations).toEqual([]);
  await start.click();

  const rulers = page.locator(".sod-rulers"), theirs = page.locator(".sod-theirs");
  await expect(rulers).toContainText(text.t("office.you.vizier"));
  await page.evaluate(() => { const { model } = window.workbench.hud; model.select(model.ownArmy().map(({ id }) => id)); });
  await expect(theirs).toHaveText(text.t("office.theirs.general", { name: "Nura" }));
  await expect(page.locator(".sod-command-row")).toHaveCount(0);
  await page.mouse.click(620, 300, { button: "right" });
  await page.keyboard.press("KeyH");
  await select(page, "barracks");
  await expect(theirs).toBeVisible();
  await expect(page.locator(".sod-selection .sod-card, .sod-command-grid button:not(:has([src*=military]))")).toHaveCount(0);
  await page.keyboard.press("KeyB");
  await expect(page.locator(".sod-bag .sod-items")).toBeVisible();
  await expect(page.locator(".sod-bag [role=tablist]").nth(1).getByRole("tab").first()).toHaveText(text.t("category.industry"));
  await expect(theirs).toHaveCount(0);
  await page.getByRole("tab", { name: text.t("category.siege") }).click();
  await expect(theirs).toBeVisible();
  await expect(page.locator(".sod-reserved > [inert]")).toBeVisible();
  expect((await audit(page)).violations).toEqual([]);
  await page.keyboard.press("F1");
  await page.getByRole("radio", { name: text.t("tax.4") }).click();
  expect((await sent(page)).map(([command]) => command)).toEqual([Command.setTax]);
  await page.keyboard.press("Escape");

  // One click says what the two have to tell each other.
  const toasts = page.locator(".sod-toasts"), calls = () => page.evaluate(() => window.workbench.online.calls);
  const tell = (call: "soldiers" | "defend" | "yes") => button(rulers, text.t(`call.${call}`)).click();
  await tell("soldiers");
  await expect(toasts).toContainText(text.t("call.sent", { name: "Nura", call: text.t("call.soldiers") }));
  await tell("defend");
  await expect(page.locator(".sod-banner")).toContainText(text.t("call.place"));
  await page.mouse.click(700, 380);
  await expect.poll(calls).toEqual([["soldiers"], ["defend", { x: expect.any(Number), y: expect.any(Number) }]]);
  await expect(page.locator(".sod-banner")).toHaveCount(0);
  await page.keyboard.press("KeyM");
  await page.mouse.click(700, 380);
  await expect.poll(async () => (await calls()).at(-1)?.[0]).toBe("look");
  await page.evaluate(() => window.workbench.online.hear("look", { x: 9000, y: 9000 }));
  await expect(toasts).toContainText(text.t("call.heard", { name: "Nura", call: text.t("call.look") }));
  await button(page.locator(".sod-beacons"), text.t("beacon.go", { name: text.t("call.look") })).click();
  await expect.poll(() => page.evaluate(() => window.workbench.stage.camera.x)).toBe(9000);
  expect((await audit(page)).violations).toEqual([]);
  for (let i = 0; i < 4; i++) await tell("yes");
  await expect(toasts).toContainText(text.t("online.error.rate_limited"));

  // Alone, one person decides everything.
  await page.evaluate(() => window.workbench.online.depart(true));
  await expect(rulers).toContainText(text.t("office.away", { name: "Nura" }));
  await expect(rulers.getByRole("button")).toHaveCount(0);
  await page.evaluate(() => { const { model } = window.workbench.hud; model.select(model.ownArmy().map(({ id }) => id)); });
  await page.keyboard.press("KeyH");
  await expect.poll(async () => (await sent(page)).at(-1)?.[0]).toBe(Command.hold);
  await page.evaluate(() => window.workbench.online.depart(false));
  await expect(page.locator(".sod-toasts")).toContainText(text.t("office.back.vizier"));
  await expect(page.locator(".sod-command-row")).toHaveCount(0);

  const leave = text.t("menu.handOver", { name: "Nura" });
  await page.evaluate(() => { window.workbench.hud.model.clearSelection(); });
  await page.keyboard.press("Escape");
  await button(page, leave).click();
  await expect(page.getByRole("dialog").last()).toContainText(text.t("menu.handOver.info", { name: "Nura" }));
  await button(page, text.t("cancel")).click();
  // The last one can only give the realm up.
  await page.evaluate(() => window.workbench.online.depart(true, true));
  await expect(rulers).toContainText(text.t("office.left", { name: "Nura" }));
  await expect(button(page, text.t("menu.surrender"))).toBeVisible();
});

test("looks for a match, and gives up", async ({ page, open, text }) => {
  await open("screen=online&signedin");
  const card = page.locator(".sod-play-card").filter({ hasText: text.t("mode.free_for_all") });
  await expect(card).toContainText(text.t("rank.placement", { have: 3, limit: RANKED.placement_matches }));
  await expect(page.locator(".sod-week li")).toHaveCount(3);
  await card.getByRole("button", { name: text.t("play.ranked") }).click();
  await expect(page.locator(".sod-seeking")).toContainText(text.t("queue.players", { have: 6, limit: 10 }));
  await expect(card.getByRole("button", { name: text.t("play.casual") })).toHaveAttribute("aria-disabled", "true");
  await button(page, text.t("online.stopSearch")).click();
  await expect(page.locator(".sod-seeking")).toHaveCount(0);
});

test("wears what has been earned, and only that", async ({ page, open, text }) => {
  await open("screen=online&signedin");
  await page.getByRole("tab", { name: text.t("profile.title") }).click();
  const person = page.locator(".sod-profile-person");
  await expect(person).toContainText(text.t("title.well_digger"));
  await person.getByRole("button", { name: text.t("profile.look") }).click();
  const wardrobe = page.getByRole("dialog", { name: text.t("profile.look") });
  const banner = (key: BannerKey) => wardrobe.getByRole("radio", { name: text.t(`banner.${key}`) });
  // Playwright waits for a control that is open, and this one stays closed.
  await banner("sultan").click({ force: true });
  await expect(banner("sultan")).toHaveAttribute("aria-checked", "false");
  await banner("caravan").click();
  await expect(banner("caravan")).toHaveAttribute("aria-checked", "true");
  await wardrobe.getByRole("radio", { name: text.lord(5) }).click();
  await wardrobe.getByRole("combobox").click();
  await page.getByRole("option", { name: text.t("title.golden_blade") }).click();
  await button(page, text.t("close")).last().click();
  await expect(person).toContainText(text.t("title.golden_blade"));
  expect(await page.evaluate(() => window.workbench.online.account.value)).toMatchObject({ portrait: 6, look: { banner: 3, title: "golden_blade" } });
});

test("ranks players by mode and shows who they are", async ({ page, open, text }) => {
  await open("screen=online&signedin");
  await page.getByRole("tab", { name: text.t("board.title") }).click();
  const first = page.locator(".sod-results tbody tr").first();
  await expect(first).toContainText("Ibex");
  await expect(first).toContainText(text.t("tier.sultan"));
  await page.getByRole("radio", { name: text.t("mode.free_for_all") }).click();
  await expect(first).toContainText("Tarek_77");
  await first.getByRole("button").click();
  await expect(page.getByRole("dialog", { name: text.t("profile.open", { name: "Tarek_77" }) })).toContainText(text.t("title.wanderer"));
});

test("tells the fallen what the match brought, and finds the next one", async ({ page, open, text }) => {
  await open("screen=online&signedin&reckoning");
  await page.evaluate(() => window.workbench.online.startMatch());
  await page.waitForFunction(() => window.workbench.match);
  await page.evaluate(() => window.workbench.match.fall(7));
  const again = button(page, text.t("play.again"));
  await expect(again).toHaveAttribute("aria-disabled", "true");
  await page.evaluate(() => window.workbench.online.settle());
  const rewards = page.locator(".sod-rewards");
  await expect(rewards).toContainText(text.t("rank.up", { rank: text.t("rank.division", { tier: text.t("tier.gold"), division: 3 }) }));
  await expect(rewards).toContainText(text.t("level.up", { level: 11 }));
  await expect(rewards).toContainText(text.t("reward.banner", { name: text.t("banner.crescent") }));
  await page.waitForTimeout(300);
  expect((await audit(page)).violations).toEqual([]);
  await again.click();
  await expect(page.locator(".sod-seeking")).toBeVisible();
});

/** The canvas is the renderer's and lies outside the interface. */
test("turns a guest into an account, and looks after it", async ({ page, open, text }) => {
  await open("screen=online");
  await page.getByRole("radio", { name: text.t("online.guest") }).click();
  await page.getByLabel(text.t("online.name")).fill("Amira");
  await page.keyboard.press("Enter");
  await button(page, text.t("online.account")).click();
  const account = page.getByRole("dialog", { name: text.t("online.account") });
  const error = (code: "name_taken" | "wrong_password"): Promise<void> => expect(account.getByRole("alert")).toHaveText(text.t(`online.error.${code}`));
  await account.getByLabel(text.t("online.name")).fill("Nura");
  await account.getByLabel(text.t("online.password")).fill("correct horse");
  await page.keyboard.press("Enter");
  await error("name_taken");
  await account.getByLabel(text.t("online.name")).fill("Amira");
  await page.keyboard.press("Enter");

  // The same window now belongs to an account with a password.
  await account.getByLabel(text.t("account.password.current")).fill("wrongpass");
  await account.getByLabel(text.t("account.password.next")).fill("another horse");
  await page.keyboard.press("Enter");
  await error("wrong_password");
  await expect(account.locator(".sod-rooms li")).toHaveCount(2);
  await account.locator(".sod-rooms").getByRole("button", { name: text.t("online.signOut") }).click();
  await expect(account.locator(".sod-rooms li")).toHaveCount(1);
  await account.getByLabel(text.t("online.name")).fill("Amira II");
  await page.keyboard.press("Enter");
  await expect(page.locator(".sod-account")).toContainText("Amira II");
  expect((await audit(page)).violations).toEqual([]);

  await account.getByRole("button", { name: text.t("account.delete") }).click();
  const last = page.getByRole("dialog", { name: text.t("account.delete") });
  await expect(last.getByRole("button", { name: text.t("account.delete.confirm") })).toHaveAttribute("aria-disabled", "true");
  await last.getByLabel(text.t("online.password")).fill("correct horse");
  await last.getByRole("button", { name: text.t("account.delete.confirm") }).click();
  await expect(page.locator(".sod-sign-in")).toBeVisible();
});

test("blocks and reports a player, and a moderator judges the report", async ({ page, open, text }) => {
  await open("screen=online");
  await page.getByLabel(text.t("online.name")).fill("Moderator");
  await page.getByLabel(text.t("online.password")).fill("correct horse");
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: text.t("board.title") }).click();
  await page.getByRole("button", { name: /Qamar/ }).click();
  const profile = page.getByRole("dialog", { name: text.t("profile.open", { name: "Qamar" }) });
  await profile.getByRole("button", { name: text.t("friends.block") }).click();
  await expect(profile.getByRole("button", { name: text.t("friends.unblock") })).toBeVisible();
  await profile.getByRole("button", { name: text.t("report.open") }).click();
  const report = page.getByRole("dialog", { name: text.t("report.title", { name: "Qamar" }) });
  await report.getByRole("combobox").click();
  await page.getByRole("option", { name: text.t("report.cheating") }).click();
  await report.getByLabel(text.t("report.details")).fill("<i>saw</i> my keep through the dark");
  await report.getByRole("button", { name: text.t("report.send") }).click();
  await expect(profile.getByRole("button", { name: text.t("report.sent") })).toBeFocused();
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: text.t("friends.title") }).click();
  const blocked = page.locator(".sod-rooms li").filter({ hasText: "Qamar" });
  await expect(blocked).toContainText(text.t("friends.blocked"));
  await blocked.getByRole("button", { name: text.t("friends.unblock") }).click();
  await expect(blocked).toHaveCount(0);

  await page.getByRole("tab", { name: text.t("moderation.title") }).click();
  const filed = page.locator(".sod-rooms > li");
  await expect(filed).toHaveCount(2);
  await expect(filed.last()).toContainText("<i>saw</i> my keep through the dark");
  expect((await audit(page)).violations).toEqual([]);
  await filed.first().getByRole("button", { name: text.t("sanction.open") }).click();
  const measure = page.getByRole("dialog", { name: text.t("sanction.title", { name: "Tarek_77" }) });
  await measure.getByRole("radio", { name: text.t("sanction.ban") }).click();
  await measure.getByLabel(text.t("sanction.reason")).fill("Insults, again");
  await measure.getByRole("button", { name: text.t("sanction.apply") }).click();
  await expect(filed).toHaveCount(1);
  await filed.getByRole("button", { name: text.t("moderation.dismiss") }).click();
  await expect(page.getByText(text.t("moderation.none"))).toBeVisible();
});

test("keeps a save in the account and brings it back", async ({ page, open, text }) => {
  await open("screen=load&signedin");
  await page.evaluate(async () => {
    await window.workbench.saves.save({ name: "Before the siege", savedAt: 1, gameVersion: "0.1.0", simulation: 1, map: 1, size: 128, seed: "7", tick: 900, day: 3, season: 0, preview: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" }, new Uint8Array(64).fill(3));
  });
  await open("screen=load&signedin");
  const [own, cloud] = [page.locator(".sod-saves > .sod-save-list li"), page.locator(".sod-saves section li")];
  await expect(page.getByText(text.t("cloud.none"))).toBeVisible();
  await own.getByRole("button", { name: text.t("cloud.keep") }).click();
  await expect(cloud).toContainText("Before the siege");
  await expect(own.getByRole("button", { name: text.t("cloud.kept") })).toHaveAttribute("aria-disabled", "true");
  await own.getByRole("button", { name: text.t("saves.delete") }).click();
  await own.getByRole("button", { name: text.t("saves.delete") }).click();
  await expect(own).toHaveCount(0);
  await cloud.getByRole("button", { name: text.t("cloud.fetch") }).click();
  await expect(own).toContainText("Before the siege");
  expect((await audit(page)).violations).toEqual([]);
  await cloud.getByRole("button", { name: text.t("saves.delete") }).click();
  await cloud.getByRole("button", { name: text.t("saves.delete") }).click();
  await expect(cloud).toHaveCount(0);
});

test("plans a march on the map of Arabia", async ({ page, open, text }) => {
  const clean = async (): Promise<void> => expect.soft((await audit(page)).violations.map(({ id, nodes }) => `${id} ${nodes[0]?.target} ${nodes[0]?.any[0]?.message ?? ""}`)).toEqual([]);
  const region = (key: string) => text.region(REGIONS.findIndex((def) => def.key === key));
  const castle = (key: string) => page.locator(".sod-war-place").filter({ hasText: region(key) });
  await open("screen=conquest");
  await button(page, text.t("conquest.begin")).click();
  await expect(page.locator(".sod-war-place")).toHaveCount(REGIONS.length);
  // Every castle and its name can be seen beside the panel, and west stays west in Arabic.
  const map = (await page.locator(".sod-war-map").boundingBox())!;
  for (const one of await page.locator(".sod-war-place").all()) {
    const box = (await one.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(map.x);
    expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  expect((await castle("petra").boundingBox())!.x).toBeLessThan((await castle("sohar").boundingBox())!.x);
  await clean();

  // A foreign castle offers the attack. The army is put together with the sliders.
  await castle("tihama").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".sod-war-panel h2")).toHaveText(region("tihama"));
  await clean();
  await button(page, text.t("conquest.attackFrom", { region: region("yanbu") })).click();
  await expect(page.getByRole("radio", { name: region("tihama") })).toBeChecked();
  await button(page, text.t("conquest.march.none")).click();
  const attack = button(page, text.t("conquest.march.attack", { region: region("tihama") }));
  await expect(attack).toHaveAttribute("aria-disabled", "true");
  const swords = page.getByRole("slider", { name: text.unit(UNITS.findIndex((def) => def.key === "swordsman")) });
  await swords.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press(text.direction.value === "rtl" ? "ArrowLeft" : "ArrowRight");
  await expect(swords).toHaveAttribute("aria-valuenow", "3");
  await clean();
  await attack.click();
  await expect(page.getByRole("dialog", { name: text.t("conquest.battle.attack", { region: region("tihama") }) })).toBeVisible();
  await clean();

  // The battle can wait while somebody looks at the map, but nothing else can be ordered.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await castle("yanbu").click();
  await expect(button(page, text.t("conquest.march"))).toHaveAttribute("aria-disabled", "true");
  await button(page, text.t("conquest.toBattle")).click();
  await button(page, text.t("conquest.battle.callOff")).click();
  await button(page, text.t("conquest.endTurn")).click();
  await expect(page.locator(".sod-war-facts")).toContainText(text.t("conquest.turn", { turn: 2 }));
});

test("the map of Arabia fits a phone", async ({ page, open, text }) => {
  for (const [width, height] of [[390, 844], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await open("screen=conquest");
    // The second time the war goes on.
    if (width === 390) await button(page, text.t("conquest.begin")).click();
    const inside = async (name: string): Promise<void> => {
      const box = (await page.locator(name).first().boundingBox())!;
      expect.soft([name, box.x >= 0, box.x + box.width <= width, box.y >= 0, box.y + box.height <= height]).toEqual([name, true, true, true, true]);
    };
    for (const name of [".sod-war-bar", ".sod-war-panel", ".sod-war-footer .sod-button", ".sod-war-actions .sod-primary"]) await inside(name);
    const map = (await page.locator(".sod-war-map").boundingBox())!;
    expect(map.height).toBeGreaterThan(height * 0.3);
    // The land is moved with a finger, and what lies beyond the edge comes into sight.
    const far = page.locator(".sod-war-place").filter({ hasText: text.region(REGIONS.findIndex((def) => def.key === "sohar")) });
    if (width === 390) {
      expect((await far.boundingBox())!.x).toBeGreaterThan(width);
      for (let i = 0; i < 3; i++) {
        await page.mouse.move(map.x + map.width - 20, map.y + map.height / 2);
        await page.mouse.down();
        await page.mouse.move(map.x + 20, map.y + map.height / 2, { steps: 4 });
        await page.mouse.up();
      }
      await expect.poll(async () => { const box = (await far.boundingBox())!; return box.x + box.width; }).toBeLessThanOrEqual(width);
    }
  }
});

const audit = (page: Page) => new AxeBuilder({ page }).exclude("body > canvas").analyze();

test("has no accessibility violations on any screen", async ({ page, open }) => {
  test.slow();
  for (const query of ["screen=main", "screen=skirmish", "screen=campaign", "screen=conquest", "screen=load", "screen=settings", "screen=credits", "screen=online", "screen=online&signedin", "screen=hud", "screen=hud&state=won", "screen=hud&tutorial"]) {
    await open(query);
    await page.waitForTimeout(query.includes("won") ? 900 : 300);
    const { violations } = await audit(page);
    expect.soft(violations.map(({ id, nodes }) => `${query}: ${id} ${nodes.slice(0, 3).map((node) => `${node.target} ${node.any[0]?.message ?? ""}`).join(" | ")}`)).toEqual([]);
  }
  await open("screen=online&signedin");
  for (const tab of await page.getByRole("tab").all()) {
    await tab.click();
    const { violations } = await audit(page);
    expect.soft(violations.map(({ id, nodes }) => `${id} ${nodes[0]?.target} ${nodes[0]?.any[0]?.message ?? ""}`)).toEqual([]);
  }
  for (const palette of PALETTES) for (const key of ["KeyB", "F1", "F2", "F3", "F4"]) {
    await open("screen=hud");
    await page.evaluate((next) => window.workbench.services.settings.update({ palette: next }), palette);
    await page.keyboard.press(key);
    const { violations } = await audit(page);
    expect.soft(violations.map(({ id, nodes }) => `${palette} ${key}: ${id} ${nodes[0]?.target} ${nodes[0]?.any[0]?.message ?? ""}`)).toEqual([]);
  }
});

test("loads every sound and plays music for every mood", async ({ page, open }, info) => {
  test.skip(info.project.name === "ar", "Sound does not depend on the language");
  test.slow();
  await open("screen=main");
  await page.mouse.click(700, 60);
  const report = await page.evaluate(async () => {
    const synth = (await import("/src/audio/synth.ts" as string)) as typeof import("../src/audio/synth");
    const samples = (await import("/src/audio/samples.ts" as string)) as typeof import("../src/audio/samples");
    const { Music, PROGRAMS } = (await import("/src/audio/music.ts" as string)) as typeof import("../src/audio/music");
    const peakOf = (data: Float32Array): number => data.reduce((high, value) => Math.max(high, Math.abs(value)), 0);
    const faulty: string[] = [];
    const check = (name: string, take: AudioBuffer): void => {
      const peak = Math.max(...Array.from({ length: take.numberOfChannels }, (_, i) => peakOf(take.getChannelData(i))));
      if (!(peak > 0.02 && peak <= 1)) faulty.push(`${name} ${peak}`);
    };
    for (const name of synth.SIGNALS) for (const take of await synth.renderSound(name, 44_100)) check(name, take);
    const decoder = new OfflineAudioContext(1, 1, 44_100);
    for (const name of Object.keys(samples.TAKES) as (keyof typeof samples.TAKES)[]) for (const file of samples.files(name)) check(file, await decoder.decodeAudioData(await (await fetch(file)).arrayBuffer()));
    const moods: Record<string, number> = {};
    for (const mood of Object.keys(PROGRAMS) as (keyof typeof PROGRAMS)[]) {
      const ctx = new AudioContext();
      const meter = new AnalyserNode(ctx, { fftSize: 32_768 });
      const music = new Music(ctx, meter);
      music.setMood(mood);
      moods[mood] = 0;
      for (let i = 0; i < 20 && moods[mood] < 0.02; i++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        const heard = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(heard);
        moods[mood] = peakOf(heard);
      }
      music.dispose();
      await ctx.close();
    }
    return { faulty, moods };
  });
  expect(report.faulty).toEqual([]);
  for (const peak of Object.values(report.moods)) { expect(peak).toBeGreaterThan(0.01); expect(peak).toBeLessThan(1.05); }
});

test("soldiers answer, rulers speak in person, and only strangers to the language read along", async ({ page, open, text }) => {
  const asked: string[] = [];
  page.on("request", (request) => { const file = /\/voices\/(.+)\.mp3/.exec(request.url())?.[1]; if (file) asked.push(decodeURIComponent(file)); });
  await open("screen=hud");
  const archer = UNITS.findIndex((def) => def.key === "archer");
  const at = await unitAt(page, archer);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => asked.some((id) => id.startsWith("archer.select."))).toBe(true);
  const caption = page.locator(".sod-subtitles p");
  if (text.language.value === "ar") await expect(caption).toHaveText(/[\u0600-\u06ff]/);
  else await expect(caption).toHaveCount(0);
  await page.evaluate((kind) => window.workbench.match.raise(kind, 0, 0, 2), EventKind.diplomacyOffer);
  const speaker = page.locator(".sod-speaker");
  await expect(speaker).toContainText(text.lord(PERSONALITIES.indexOf("merchant")));
  await expect(speaker).toContainText(SPEECH["merchant.offer"][text.language.value]);
  await expect(speaker).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate((kind) => window.workbench.match.raise(kind, 48, 48), EventKind.underAttack);
  await expect.poll(() => asked.at(-1)).toBe("narrator.underAttack");
});

test("keeps the place in the tutorial while the bag is open", async ({ page, open, text }) => {
  await open("screen=hud&tutorial");
  const hint = page.locator(".sod-hint p");
  await expect(hint).toHaveText(text.t("hint.camera"));
  await button(page, text.t("hint.next")).click();
  // This realm already has every building the next steps ask for, so they pass by themselves.
  await expect(hint).toHaveText(text.t("hint.select"));
  await page.keyboard.press("Tab");
  await expect(hint).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(hint).toHaveText(text.t("hint.select"));
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });
  test("confirms a building before placing it", async ({ page, open, text }) => {
    await open("screen=hud");
    await bagButton(page, text).tap();
    await page.getByRole("tab", { name: text.t("category.town") }).tap();
    await page.locator(".sod-card").first().tap();
    await page.touchscreen.tap(420, 300);
    await expect(page.locator(".sod-banner .sod-primary")).toBeVisible();
    expect(await sent(page)).toEqual([]);
    await page.locator(".sod-banner .sod-primary").tap();
    await expect.poll(async () => (await sent(page)).length).toBe(1);
  });
});
