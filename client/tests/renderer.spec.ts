import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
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

/** Share of the picture that is sand and that is river, and how many shades it has. */
async function look(page: Page): Promise<{ sand: number; river: number; shades: number }> {
  const shot = (await page.screenshot()).toString("base64");
  return page.evaluate(async (png) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const shades = new Set<number>();
    let [sand, river] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      shades.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
      if (r > 120 && r > g && g > b + 20) sand++;
      if (b > 70 && g > r + 25 && b > r + 25) river++;
    }
    const pixels = data.length / 4;
    return { sand: sand / pixels, river: river / pixels, shades: shades.size };
  }, shot);
}

for (const backend of ["webgpu", "webgl2"] as const) {
  test(`the settlement is drawn with ${backend}, answers picks and cleans up`, async ({}, info) => {
    const browser: Browser = await chromium.launch({ args: backend === "webgpu" ? WEBGPU : [] });
    try {
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
      await page.goto(`${bench}&zoom=0.5&renderer=${backend}`);
      await expect.poll(() => frames(page), { timeout: 120_000 }).toBeGreaterThan(5);
      await page.waitForFunction(() => document.body.dataset["loading"] === "false", null, { timeout: 120_000 });
      await expect.poll(async () => (await look(page)).river, { timeout: 120_000 }).toBeGreaterThan(0.02);
      const seen = await look(page);
      await page.screenshot({ path: info.outputPath(`${backend}.png`) });
      expect(seen.sand).toBeGreaterThan(0.3);
      expect(seen.shades).toBeGreaterThan(200);
      const stats = await page.evaluate(() => window.world.stats);
      expect(stats.backend).toBe(backend);
      expect(stats.units).toBeGreaterThan(50);
      expect(stats.buildings).toBeGreaterThan(50);
      expect(stats.drawCalls).toBeLessThan(250);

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
        await expect.poll(async () => (await look(page)).sand, { timeout: 60_000 }).toBeGreaterThan(0.3);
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
