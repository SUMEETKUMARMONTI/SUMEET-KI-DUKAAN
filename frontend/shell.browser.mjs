import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4183, strictPort: true },
});
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : "chrome",
});
try {
  for (const width of [360, 768, 1280, 1920]) {
    const page = await browser.newPage({
      viewport: { width, height: 860 },
      colorScheme: "light",
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const product = {
      name: "Pebble Pocket Speaker",
      id: 1,
      price_cents: 279920,
      stock: 4,
      images: [],
      slug: "pebble-pocket-speaker",
      category: { name: "Audio" },
    };
    const categories = [
      "Audio",
      "Office",
      "Fitness",
      "Kitchen",
      "Outdoors",
    ].map((name) => ({ name, slug: name.toLowerCase() }));
    const items = [
      product,
      ...Array.from({ length: 11 }, (_, i) => ({
        ...product,
        id: i + 2,
        slug: "item-" + i,
        name: "Test product " + i,
      })),
    ];
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({
        json: route.request().url().includes("products?")
          ? { items, total: items.length }
          : categories,
      }),
    );
    await page.goto("http://127.0.0.1:4183/");
    const btn = (name) => page.getByRole("button", { name, exact: true });
    await btn("Add Pebble Pocket Speaker").waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const fits = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "overflow at " + width,
      );
    await fits();
    if (process.env.PREVIEW_DIR)
      await page.screenshot({
        path: process.env.PREVIEW_DIR + "/" + width + ".png",
        fullPage: true,
      });
    await btn("Next collection").click();
    await btn("Shop office").waitFor();
    await btn("Previous collection").click();
    await btn("Shop audio").waitFor();
    await page.getByRole("timer").waitFor();
    await page.getByRole("heading", { name: "New arrivals" }).waitFor();
    await page.getByPlaceholder("you@example.com").fill("test@example.com");
    await btn("Preview newsletter signup").click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await btn("Kitchen").click();
    await page.getByRole("heading", { name: "Kitchen" }).waitFor();
    await btn("SUMEET KI DUKAAN").click();
    await btn("Shop audio").waitFor();
    const search = page.getByRole("combobox", { name: "Search products" });
    await search.fill("Pebble");
    await page.getByRole("option", { name: /Pebble/ }).waitFor();
    await search.press("ArrowDown");
    assert.equal(await search.getAttribute("aria-activedescendant"), "match0");
    await search.press("Escape");
    await btn("Use dark mode").click();
    await page.reload();
    await btn("Use light mode").waitFor();
    await fits();
    if (width === 360) {
      await btn("Open menu").click();
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
    } else {
      await page.getByLabel("Account menu").click();
      await btn("Sign in to shop").waitFor();
      await page.keyboard.press("Escape");
    }
    await btn("Account").click();
    await btn("Sign in").waitFor();
    await fits();
    assert.deepEqual(errors, []);
    console.log(width, "passed");
    await page.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
