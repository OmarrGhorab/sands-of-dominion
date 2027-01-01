import { expect, test } from "@playwright/test";

test("simulation, model and effect run together in the browser", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/");
  await expect.poll(async () => Number(await page.locator("body").getAttribute("data-tick"))).toBeGreaterThan(20);
  await expect.poll(async () => Number(await page.locator("body").getAttribute("data-frame"))).toBeGreaterThan(3);
  await page.screenshot({ path: info.outputPath("scene.png") });
  expect(errors).toEqual([]);
});
