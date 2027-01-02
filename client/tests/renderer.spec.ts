import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { createServer, type ViteDevServer } from "vite";
import type { World } from "../src/renderer";

/** The bench is not part of the shipped build, so this spec serves it itself. Chromium draws both backends in software. */
const WEBGPU = [
  "--enable-unsafe-webgpu", "--use-webgpu-adapter=swiftshader", "--use-angle=swiftshader", "--use-vulkan=swiftshader",
  "--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan", "--disable-vulkan-surface",
];

let server: ViteDevServer;
let bench: string;
test.describe.configure({ timeout: 240_000 });
test.beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: "error" });
  await server.listen();
  bench = `http://localhost:${(server.httpServer!.address() as AddressInfo).port}/dev/renderer.html?bare&quality=low&sharpness=0.5`;
});
test.afterAll(() => server.close());

const frames = (page: Page) => page.evaluate(() => Number(document.body.dataset["frames"]));

/**
 * Share of the picture that is sand and that is river, how far down the river lies, how many shades there are, and how
 * bright it is on average, from 0 to 1.
 * The desk is an empty page: one that draws the world in software has hardly any time left to read a picture.
 */
function look(desk: Page, picture: Buffer): Promise<{ sand: number; river: number; down: number; shades: number; light: number }> {
  return desk.evaluate(async (png) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const shades = new Set<number>();
    let [sand, river, down, light] = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      shades.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
      light += (r * 0.3 + g * 0.59 + b * 0.11) / 255;
      if (r > 120 && r > g && g > b + 20) sand++;
      if (b > 70 && g > r + 25 && b > r + 25) { river++; down += Math.floor(i / 4 / canvas.width); }
    }
    const pixels = data.length / 4;
    return { sand: sand / pixels, river: river / pixels, down: down / river / canvas.height, shades: shades.size, light: light / pixels };
  }, picture.toString("base64"));
}

for (const backend of ["webgpu", "webgl2"] as const) {
  test(`the settlement is drawn with ${backend}, answers picks and cleans up`, async ({}, info) => {
    const browser: Browser = await chromium.launch({ args: backend === "webgpu" ? WEBGPU : [] });
    try {
      const desk = await browser.newPage();
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
      await page.goto(`${bench}&zoom=0.5&renderer=${backend}`);
      await expect.poll(() => frames(page), { timeout: 120_000 }).toBeGreaterThan(5);
      await page.waitForFunction(() => document.body.dataset["loading"] === "false", null, { timeout: 120_000 });
      let seen = { sand: 0, river: 0, down: 0, shades: 0, light: 0 };
      await expect.poll(async () => {
        seen = await look(desk, await page.screenshot({ path: info.outputPath(`${backend}.png`) }));
        return seen.river;
      }, { timeout: 120_000 }).toBeGreaterThan(0.02);
      expect(seen.sand).toBeGreaterThan(0.3);
      expect(seen.shades).toBeGreaterThan(200);
      const stats = await page.evaluate(() => window.world.stats);
      expect(stats.backend).toBe(backend);
      expect(stats.units).toBeGreaterThan(50);
      expect(stats.buildings).toBeGreaterThan(50);
      expect(stats.drawCalls).toBeLessThan(250);

      // The photo for the map shows the whole land from above, with the river that runs through its north at the top.
      await page.waitForFunction(() => window.world.aerial, null, { timeout: 60_000 });
      const photo = Buffer.from(await page.evaluate(() => window.world.aerial!.image.toDataURL().split(",")[1]!), "base64");
      await writeFile(info.outputPath(`${backend}-photo.png`), photo);
      const land = await look(desk, photo);
      expect(land.sand).toBeGreaterThan(0.4);
      expect(land.river).toBeGreaterThan(0.04);
      expect(land.down).toBeLessThan(0.45);
      // And the world on screen goes on.
      const still = await page.screenshot();
      await expect.poll(async () => still.equals(await page.screenshot()), { timeout: 30_000 }).toBe(false);

      // Night takes the color out of the sand, but the land can still be read, and fires light some of it.
      await page.evaluate(() => { window.fixture.night = 255; });
      let night = seen;
      await expect.poll(async () => (night = await look(desk, await page.screenshot({ path: info.outputPath(`${backend}-night.png`) }))).light, { timeout: 60_000 }).toBeLessThan(seen.light * 0.75);
      expect(night.light).toBeGreaterThan(seen.light * 0.3);
      expect(night.sand).toBeLessThan(seen.sand * 0.6);
      expect(night.sand).toBeGreaterThan(0.01);
      await page.evaluate(() => { window.fixture.night = 0; });
      await expect.poll(async () => (await look(desk, await page.screenshot())).light, { timeout: 60_000 }).toBeGreaterThan(seen.light * 0.95);

      // The middle of the screen is the middle of the view, and a zoom keeps the ground under the pointer.
      const [center, before, after] = await page.evaluate(async () => {
        const { world } = window;
        const wait = () => new Promise((done) => setTimeout(done, 3000));
        world.camera.moveTo(62 * 1024, 98 * 1024, true);
        await wait();
        const middle = world.pick(320, 180)!;
        const old = world.pick(500, 100)!;
        world.camera.zoomBy(1.6, 500, 100);
        await wait();
        return [middle, old, world.pick(500, 100)!];
      });
      expect(Math.hypot(center.x - 62 * 1024, center.y - 98 * 1024)).toBeLessThan(1500);
      expect(Math.hypot(before.x - after.x, before.y - after.y)).toBeLessThan(700);

      if (backend === "webgl2") {
        // A lost context comes back with the whole world.
        await page.evaluate(() => {
          const lose = document.querySelector("canvas")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
          lose.loseContext();
          setTimeout(() => lose.restoreContext(), 300);
        });
        await page.waitForTimeout(1000);
        const resumed = await frames(page);
        await expect.poll(() => frames(page), { timeout: 60_000 }).toBeGreaterThan(resumed + 3);
        await expect.poll(async () => (await look(desk, await page.screenshot())).sand, { timeout: 60_000 }).toBeGreaterThan(0.3);
      }
      expect(errors).toEqual([]);

      const left = await page.evaluate(() => {
        const world = window.world as World & { renderer: { info: { memory: { geometries: number; textures: number } } } };
        world.dispose();
        return { ...world.renderer.info.memory, canvases: document.querySelectorAll("canvas").length };
      });
      expect(left.canvases).toBe(0);
      // Three.js keeps a full-screen quad or two of its own.
      expect(left.geometries).toBeLessThanOrEqual(3);
    } finally {
      await browser.close();
    }
  });
}
