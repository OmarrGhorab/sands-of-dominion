import { expect, test, type Page } from "@playwright/test";
import type { MatchModel } from "../src/input/model";
import { BUILDINGS, UNITS } from "../src/generated/data";
import type { World } from "../src/renderer";
import type { LocalMatch } from "../src/simulation/local";

/**
 * The first playable demonstration, driven like a player drives it: mouse, keys and the game's own buttons. `window.sod`
 * only tells where things are on screen and how the world answered.
 */
declare global { interface Window { sod: { match: LocalMatch; world: World; hud: { model: MatchModel } } } }

const TILE = 1024;

/** Where a ground point is on screen. The camera is orthographic, so three picks give the whole mapping. */
async function screen(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(([x, y]) => {
    const { world } = window.sod;
    const at = { x: innerWidth / 2, y: innerHeight / 2 };
    for (let i = 0; i < 6; i++) {
      const o = world.pick(at.x, at.y), a = world.pick(at.x + 20, at.y), b = world.pick(at.x, at.y + 20);
      if (!o || !a || !b) throw new Error("Nothing under the pointer");
      const ax = (a.x - o.x) / 20, ay = (a.y - o.y) / 20, bx = (b.x - o.x) / 20, by = (b.y - o.y) / 20;
      const det = ax * by - ay * bx;
      at.x += ((x! - o.x) * by - (y! - o.y) * bx) / det;
      at.y += ((y! - o.y) * ax - (x! - o.x) * ay) / det;
    }
    return at;
  }, [x, y]);
}
const tile = (page: Page, x: number, y: number) => screen(page, (x + 0.5) * TILE, (y + 0.5) * TILE);
const look = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => window.sod.world.camera.moveTo(x! * 1024, y! * 1024, true), [x, y]);
const army = (page: Page) => page.evaluate(() => window.sod.hud.model.units((kind, owner) => owner === 0 && kind !== 0).map(({ id, kind, x, y }) => ({ id, kind, x, y })));
const buildings = (page: Page, kind: number, owner = 0) => page.evaluate(([kind, owner]) => window.sod.hud.model.buildings((k, o) => k === kind && o === owner).map(({ id, x, y, progress }) => ({ id, x, y, progress })), [kind, owner] as const);
const kindOf = (key: string) => BUILDINGS.findIndex((def) => def.key === key);

async function open(page: Page, url = "/?play&sharpness=0.25"): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(() => { localStorage.setItem("sod.settings", JSON.stringify({ quality: "low", language: "en" })); });
  await page.goto(url);
  return errors;
}
async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => window.sod && !window.sod.world.loading && window.sod.hud.model.view !== undefined && window.sod.match.tick > 5, undefined, { timeout: 45_000 });
  await expect(page.locator(".sod-loading")).toHaveCount(0);
}

const camera = (page: Page) => page.evaluate(() => { const { x, y, zoom, rotation, tilt } = window.sod.world.camera; return { x, y, zoom, rotation, tilt }; });
/** The camera once it has glided to where it was sent. Counted in frames, because between two of them everything seems to stand still. */
async function atRest(page: Page): ReturnType<typeof camera> {
  await page.evaluate(async () => {
    const frame = () => new Promise(requestAnimationFrame);
    const { camera } = window.sod.world;
    for (let last = ""; last !== `${camera.x} ${camera.y}`;) { last = `${camera.x} ${camera.y}`; await frame(); await frame(); }
  });
  return camera(page);
}
async function middleDrag(page: Page): Promise<void> {
  await page.mouse.move(640, 300);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(740, 360, { steps: 3 });
  await page.mouse.up({ button: "middle" });
}

test("keys, the edges of the screen and the middle button move the camera, and nothing turns it", async ({ page }) => {
  const errors = await open(page, "/?play&sharpness=0.1");
  await ready(page);
  /** How far the camera went to the right and down the screen, in tiles. It looks across the corners of the tiles. */
  const went = (from: { x: number; y: number }, to: { x: number; y: number }) => { const [x, y] = [(to.x - from.x) / TILE, (to.y - from.y) / TILE]; return { right: (x - y) * Math.SQRT1_2, down: (x + y) * Math.SQRT1_2 }; };
  const before = await camera(page);
  await page.keyboard.down("KeyD");
  await expect.poll(async () => went(before, await camera(page)).right).toBeGreaterThan(2);
  await page.keyboard.up("KeyD");

  for (const [x, y, right, down] of [[0, 400, -1, 0], [1279, 400, 1, 0], [640, 719, 0, 1], [640, 0, 0, -1]] as const) {
    await page.mouse.move(640, 300);
    const from = await atRest(page);
    await page.mouse.move(x, y);
    await expect.poll(async () => { const way = went(from, await camera(page)); return way.right * right + way.down * down; }).toBeGreaterThan(2);
    await page.mouse.move(640, 300);
    const way = went(from, await atRest(page));
    expect(Math.abs(way.right * down) + Math.abs(way.down * right)).toBeLessThan(0.1);
  }

  // The middle button takes the land along.
  const level = await atRest(page);
  await middleDrag(page);
  await page.keyboard.press("KeyE");
  const moved = await atRest(page);
  expect(went(level, moved).right).toBeLessThan(-1);
  expect(went(level, moved).down).toBeLessThan(-1);
  expect(moved).toMatchObject({ rotation: 0, tilt: level.tilt });
  expect(errors).toEqual([]);
});

test("the camera zooms, and turns for whoever allows it", async ({ page }) => {
  const errors = await open(page, "/?play&sharpness=0.1");
  await ready(page);
  const before = await camera(page);
  await page.mouse.move(640, 300);
  await page.mouse.wheel(0, 400);
  await expect.poll(async () => (await camera(page)).zoom).toBeLessThan(before.zoom * 0.95);

  const allowTurning = async () => {
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("tab", { name: "Controls" }).click();
    const angle = await page.getByRole("slider", { name: "Viewing angle" }).getAttribute("aria-valuenow");
    await page.getByRole("switch", { name: "Turn the camera" }).click();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    return Number(angle);
  };
  await allowTurning();
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await camera(page)).rotation).toBe(1);
  await middleDrag(page);
  const turned = await camera(page);
  expect(Math.abs(turned.rotation - 1)).toBeCloseTo(100 / 420, 2);
  expect(turned.tilt).toBeCloseTo(before.tilt + 9, 1);

  // Whoever takes that back is not left with a crooked map.
  expect(await allowTurning()).toBe(Math.round(turned.tilt));
  expect((await camera(page)).rotation).toBe(0);
  expect(errors).toEqual([]);
});

test("soldiers are boxed, ordered and march, and say so", async ({ page }) => {
  const said: string[] = [];
  page.on("response", (answer) => { const line = /\/voices\/\w+\.(\w+)\.\d\.mp3$/.exec(answer.url())?.[1]; if (line && answer.ok()) said.push(line); });
  await open(page);
  await ready(page);
  // Sound starts with the first click, which is in the menu for a player.
  await page.mouse.click(640, 200);
  const spears = (await army(page)).filter((unit) => unit.y > 85 * TILE && unit.y < 89 * TILE);
  await look(page, 56, 86);
  const points = await Promise.all(spears.map((unit) => screen(page, unit.x, unit.y)));
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  // Soldiers don't interrupt the enemy ruler, who greets in the first seconds of a match, so they may have to be asked again.
  await expect(async () => {
    await page.mouse.move(Math.max(4, Math.min(...xs) - 12), Math.min(...ys) - 24);
    await page.mouse.down();
    await page.mouse.move(Math.max(...xs) + 12, Math.min(530, Math.max(...ys) + 12), { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => said, { timeout: 2000 }).toContain("select");
  }).toPass({ timeout: 60_000 });
  const chosen = await page.evaluate(() => [...window.sod.hud.model.selection.value.units]);
  expect(chosen.length).toBeGreaterThan(10);
  const goal = await tile(page, 48, 82);
  await page.mouse.click(goal.x, goal.y, { button: "right" });
  await expect.poll(() => said).toContain("move");
  await page.evaluate(() => window.sod.match.setSpeed(4));
  await expect.poll(async () => {
    const there = (await army(page)).filter((unit) => chosen.includes(unit.id));
    return there.filter((unit) => Math.hypot(unit.x - 48.5 * TILE, unit.y - 82.5 * TILE) < 7 * TILE).length / there.length;
  }, { timeout: 40_000 }).toBeGreaterThan(0.7);
});

test("a house and a wall are built, and soldiers recruited", async ({ page }) => {
  await open(page);
  await ready(page);
  await page.evaluate(() => window.sod.match.setSpeed(4));
  const houses = (await buildings(page, kindOf("house"))).length;
  await look(page, 46, 88);
  await page.keyboard.press("Tab");
  await page.getByRole("tab", { name: "Town" }).click();
  await page.getByRole("button", { name: /^House/ }).click();
  let at = await tile(page, 44, 90);
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await buildings(page, kindOf("house"))).length).toBe(houses + 1);
  await expect.poll(async () => (await buildings(page, kindOf("house"))).every((house) => house.progress === 255), { timeout: 30_000 }).toBe(true);

  const walls = (await buildings(page, kindOf("sandstone_wall"))).length;
  await page.getByRole("button", { name: "Inventory" }).click();
  await page.getByRole("tab", { name: "Castle" }).click();
  await page.getByRole("button", { name: /^Sandstone wall/ }).click();
  at = await tile(page, 42, 94);
  const end = await tile(page, 47, 94);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await buildings(page, kindOf("sandstone_wall"))).length).toBe(walls + 6);

  const soldiers = (await army(page)).length;
  const barracks = (await buildings(page, kindOf("barracks")))[0]!;
  await look(page, barracks.x + 2, barracks.y + 2);
  // Nobody may walk in front of the barracks between finding them and the click, which would mean that person.
  await page.evaluate(() => window.sod.match.setPaused(true));
  const spot = await page.evaluate((id) => {
    const free = (x: number, y: number): boolean => { const found = window.sod.world.pick(x, y); return found?.building === id && found.unit === undefined; };
    for (let y = 120; y < 520; y += 8) for (let x = 400; x < 900; x += 8) if ([-16, 0, 16].every((off) => free(x + off, y) && free(x, y + off))) return { x, y };
    throw new Error("The barracks are not on screen");
  }, barracks.id);
  await page.mouse.click(spot.x, spot.y);
  await page.getByRole("button", { name: /^Militia/ }).click();
  await page.evaluate(() => window.sod.match.setPaused(false));
  await page.getByRole("button", { name: /^Gathering point/ }).click();
  const flag = await tile(page, barracks.x + 2, barracks.y + 8);
  await page.mouse.click(flag.x, flag.y);
  await expect.poll(() => page.evaluate(async (id) => (await window.sod.match.inspect(id))?.[13] ?? -1, barracks.id)).toBeGreaterThan(0);
  await expect.poll(async () => (await army(page)).length, { timeout: 30_000 }).toBeGreaterThan(soldiers);
});

test("the catapult breaks the outpost's wall, and the match is saved and continued", async ({ page }, info) => {
  await open(page);
  await ready(page);
  await page.evaluate(() => window.sod.match.setSpeed(4));
  const CATAPULT = UNITS.findIndex((def) => def.key === "catapult");
  const catapult = (await army(page)).find((unit) => unit.kind === CATAPULT)!;
  await look(page, catapult.x / TILE, catapult.y / TILE + 2);
  let at = await screen(page, catapult.x, catapult.y);
  await page.mouse.click(at.x, at.y - 6);
  expect(await page.evaluate(() => [...window.sod.hud.model.selection.value.units])).toEqual([catapult.id]);
  const near = await tile(page, 54, 96);
  await page.mouse.click(near.x, near.y, { button: "right" });
  const WALL = kindOf("sandstone_wall");
  await expect.poll(async () => (await buildings(page, WALL, 1)).length, { timeout: 30_000 }).toBeGreaterThan(5);
  const before = await buildings(page, WALL, 1);
  const target = before[Math.floor(before.length / 2)]!;
  await look(page, target.x, target.y);
  at = await tile(page, target.x, target.y);
  await page.mouse.click(at.x, at.y - 10, { button: "right" });
  // Others come into view meanwhile, so counting them would not do.
  const broken = async () => { const now = new Set((await buildings(page, WALL, 1)).map((wall) => wall.id)); return before.filter((wall) => !now.has(wall.id)).length; };
  await expect(page.locator(".sod-minimap.is-alarmed .sod-mark.is-danger").first()).toBeAttached({ timeout: 50_000 });
  await expect.poll(broken, { timeout: 50_000 }).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath("siege.png") });

  await page.keyboard.press("F5");
  await expect(page.getByText("Game saved")).toBeVisible();
  const saved = await page.evaluate(() => ({ tick: window.sod.match.tick, units: window.sod.hud.model.units((_, owner) => owner === 0).length }));
  await page.goto("/?sharpness=0.25");
  await page.getByRole("button", { name: "Continue" }).click();
  await ready(page);
  const loaded = await page.evaluate(() => ({ tick: window.sod.match.tick, units: window.sod.hud.model.units((_, owner) => owner === 0).length }));
  expect(loaded.tick).toBeGreaterThan(saved.tick - 200);
  expect(Math.abs(loaded.units - saved.units)).toBeLessThan(5);
  expect(await broken()).toBeGreaterThan(0);
});

test("engineers dig a tunnel under the outpost's wall and bring it down", async ({ page }, info) => {
  const errors = await open(page);
  await ready(page);
  await page.evaluate(() => window.sod.match.setSpeed(6));
  await page.keyboard.press("F2");
  const engineers = page.locator(".sod-card.is-recruit", { hasText: "Engineer" }).last();
  await engineers.click({ modifiers: ["Shift"] });
  const ENGINEER = UNITS.findIndex((def) => def.key === "engineer");
  await expect.poll(async () => (await army(page)).filter((unit) => unit.kind === ENGINEER).length, { timeout: 40_000 }).toBeGreaterThan(2);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+KeyA");
  await look(page, 54, 94);
  const near = await tile(page, 54, 97);
  await page.mouse.click(near.x, near.y, { button: "right" });
  const WALL = kindOf("sandstone_wall");
  await expect.poll(async () => (await buildings(page, WALL, 1)).length, { timeout: 40_000 }).toBeGreaterThan(5);
  const walls = (await buildings(page, WALL, 1)).sort((a, b) => a.x - b.x);
  const target = walls[Math.floor(walls.length / 2)]!;

  await page.keyboard.press("F2");
  await page.locator(".sod-army-row", { hasText: "Engineer" }).first().click();
  await page.keyboard.press("KeyJ");
  await expect(page.locator(".sod-banner")).toContainText("Dig a tunnel");
  await look(page, target.x, target.y);
  let at = await tile(page, target.x, target.y);
  await page.mouse.click(at.x, at.y - 10);
  const TUNNEL = kindOf("tunnel");
  await expect.poll(async () => (await buildings(page, TUNNEL)).length).toBe(1);
  const [entrance] = await buildings(page, TUNNEL);
  await expect.poll(() => page.evaluate((id) => window.sod.hud.model.building(id)?.good, entrance!.id), { timeout: 60_000 }).toBe(1);
  await page.keyboard.press("Escape");
  await look(page, entrance!.x, entrance!.y);
  at = await tile(page, entrance!.x + 0.5, entrance!.y + 0.5);
  await page.mouse.click(at.x, at.y - 6);
  await page.screenshot({ path: info.outputPath("tunnel.png") });
  await page.getByRole("button", { name: "Collapse the tunnel", exact: true }).click();
  await expect.poll(async () => (await buildings(page, WALL, 1)).some((wall) => wall.id === target.id)).toBe(false);
  await expect.poll(async () => (await buildings(page, TUNNEL)).length).toBe(0);
  expect(errors).toEqual([]);
});

test("a map is drawn, saved and played", async ({ page }) => {
  const errors = await open(page, "/?sharpness=0.25");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Map editor").click();
  await button("New map").click();
  await button("Open the editor").click();
  await page.waitForFunction(() => window.sod && !window.sod.world.loading && window.sod.hud.model.view !== undefined, undefined, { timeout: 45_000 });
  const water = () => page.evaluate(() => window.sod.hud.model.terrain.reduce((sum, terrain) => sum + (terrain === 7 ? 1 : 0), 0));
  const before = await water();
  await button("Water").click();
  await page.mouse.move(420, 200);
  await page.mouse.down();
  await page.mouse.move(560, 260, { steps: 5 });
  await page.mouse.up();
  await expect.poll(water).toBeGreaterThan(before + 5);
  await button("Name and goals").click();
  await page.getByLabel("Name", { exact: true }).fill("Two lakes");
  await button("Done").click();
  await button("Save and play").click();
  await page.waitForFunction(() => window.sod?.match.tick > 5, undefined, { timeout: 45_000 });
  // Counted here and not in the editor, where a slow machine still draws the end of the stroke long after the pointer is up.
  const drawn = await water();
  expect(drawn).toBeGreaterThan(before + 5);
  await page.keyboard.press("Escape");
  await button("Leave match").click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Leave match", exact: true }).click();
  await button("Map editor").click();
  await expect(page.getByText("Two lakes")).toBeVisible();
  await button("Edit").click();
  await page.waitForFunction(() => window.sod && !window.sod.world.loading && window.sod.hud.model.view !== undefined, undefined, { timeout: 45_000 });
  await expect.poll(water).toBe(drawn);
  expect(errors).toEqual([]);
});

test("survival sets raiders against the castle", async ({ page }) => {
  const errors = await open(page, "/?sharpness=0.25");
  await page.getByRole("button", { name: "New skirmish", exact: true }).click();
  await page.getByRole("radio", { name: "Survival", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Beat back the last one to win");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await ready(page);
  await expect(page.locator(".sod-goal")).toContainText("Beat back every raid: 0 of 10 so far");
  await page.evaluate(() => window.sod.match.setSpeed(4));
  await expect(page.locator(".sod-toasts")).toContainText("Raid 1 of 10", { timeout: 90_000 });
  await expect(page.locator(".sod-goal")).toContainText("1 of 10");
  expect(errors).toEqual([]);
});
