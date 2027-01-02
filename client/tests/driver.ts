import type { Page } from "@playwright/test";
import type { MatchModel } from "../src/input/model";
import type { World } from "../src/renderer";
import type { LocalMatch } from "../src/simulation/local";

/** Drives the game like a player does. `window.sod` only tells where things are on screen and how the world answered. */
declare global { interface Window { sod: { match: LocalMatch; world: World; hud: { model: MatchModel } } } }

export const TILE = 1024;

/** Where a ground point is on screen. The camera is orthographic, so three picks give the whole mapping. */
export async function screen(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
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
export const tile = (page: Page, x: number, y: number) => screen(page, (x + 0.5) * TILE, (y + 0.5) * TILE);
export const look = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => window.sod.world.camera.moveTo(x! * 1024, y! * 1024, true), [x, y]);

/** Opens the game and collects what goes wrong on the page. */
export async function open(page: Page, url = "/?play&sharpness=0.25"): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(() => { localStorage.setItem("sod.settings", JSON.stringify({ quality: "low", language: "en" })); });
  await page.goto(url);
  return errors;
}
