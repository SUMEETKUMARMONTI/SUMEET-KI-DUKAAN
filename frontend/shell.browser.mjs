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
      category: { name: "Audio", slug: "audio" },
      description: "A portable speaker for your desk.",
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
    let staff = false;
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const cart = {
        items: [
          {
            product_id: 1,
            product_name: product.name,
            unit_price_cents: 279920,
            quantity: 1,
            available: true,
          },
        ],
        total_cents: 279920,
      };
      const responses = {
        "/auth/login": { access_token: "fixture", refresh_token: "fixture" },
        "/auth/me": { role: "customer", email: "buyer@example.com" },
        "/customer": {
          addresses: [{ id: 1, shipping_address: "10 Test Road, Pune" }],
          reviews: [],
          wishlist: [],
        },
        "/customer/wishlist": [],
        "/cart": cart,
        "/checkout": {
          ...cart,
          id: 42,
          status: "pending",
          currency: "INR",
          shipping_address: "10 Test Road, Pune",
        },
        "/payments/orders/42/demo": { proof: "0".repeat(64) },
        "/orders/42": {
          ...cart,
          id: 42,
          status: "confirmed",
          currency: "INR",
          shipping_address: "10 Test Road, Pune",
        },
      };
      if (path.endsWith("/admin/login")) {
        staff = true;
        return route.fulfill({
          json: { access_token: "staff", refresh_token: "fixture" },
        });
      }
      if (staff && path.endsWith("/auth/me"))
        return route.fulfill({
          json: { role: "admin", email: "admin@example.com" },
        });
      if (path.endsWith("/admin/dashboard"))
        return route.fulfill({
          json: {
            orders: 1,
            low_stock: 1,
            customers: 1,
            awaiting_shipment: 0,
            pending: 0,
            sales_cents: 0,
            daily: Array.from({ length: 7 }, (_, i) => ({
              day: "2026-01-0" + (i + 1),
              sales_cents: 0,
              purchases: 0,
            })),
          },
        });
      if (path.endsWith("/admin/orders")) return route.fulfill({ json: [] });
      const response = responses[path.replace("/api/v1", "")];
      if (response) return route.fulfill({ json: response });
      const rating = path.includes("/1/") ? 5 : 2;
      return route.fulfill({
        json: path.endsWith("/reviews")
          ? {
              average: rating,
              total: 1,
              items: [
                {
                  id: 1,
                  rating,
                  body: "Great sound",
                  created_at: "2026-01-01",
                },
              ],
            }
          : path.endsWith("/products/1")
            ? {
                ...product,
                price_cents: 249900,
                images: ["/hero.webp", "/0.webp"],
              }
            : path.endsWith("/products")
              ? { items, total: items.length }
              : categories,
      });
    });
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
        path: process.env.PREVIEW_DIR + "/" + width + ".webp",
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
    await btn("List view").click();
    await fits();
    if (width < 900) await btn("Filters").click();
    await page.getByLabel("Customer rating").selectOption("4");
    await page.getByLabel("Min ₹").fill("200");
    await page.getByLabel("Max ₹").fill("100");
    assert.equal(await btn("Apply filters").isEnabled(), false);
    await page.getByLabel("Max ₹").fill("3000");
    await btn("Apply filters").click();
    await page.getByText("1 product", { exact: true }).waitFor();
    await btn("Grid view").click();
    await btn("View Pebble Pocket Speaker").click();
    await page.getByText("Only 4 left").waitFor();
    await page.locator("del").waitFor();
    await btn("Image 2").click();
    await btn("Zoom product image").click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await btn("Increase quantity").click();
    assert.equal(
      await page.getByLabel("Quantity", { exact: true }).inputValue(),
      "2",
    );
    await page.getByRole("tab", { name: "Specifications" }).click();
    await page.getByText("Product code").waitFor();
    await page.getByRole("tab", { name: "Reviews" }).click();
    await page.getByText("Great sound").waitFor();
    await page.getByRole("heading", { name: "More in Audio" }).waitFor();
    await fits();
    await btn("Buy now").click();
    await btn("Sign in").waitFor();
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
    await page.locator('input[name="email"]').fill("buyer@example.com");
    await page.locator('input[name="password"]').fill("test-input-only");
    await btn("Sign in").click();
    await page.getByText("Signed in", { exact: true }).waitFor();
    await btn("Shopping bag").click();
    await btn("Checkout").waitFor();
    await fits();
    await btn("Checkout").click();
    await btn("10 Test Road, Pune").click();
    await fits();
    await btn("Continue to payment").click();
    await fits();
    await btn("Review order").click();
    await fits();
    await btn("Reserve and continue").click();
    await page.getByText("Open demo on this device").waitFor();
    await fits();
    await btn("Refresh status").click();
    await page.getByRole("heading", { name: "Demo order confirmed" }).waitFor();
    await fits();
    await page.goto("http://127.0.0.1:4183/admin/login");
    await page.locator('input[name="email"]').fill("admin@example.com");
    await page.locator('input[name="password"]').fill("staff-input-only");
    await btn("Sign in").click();
    await page.getByText("Recent activity", { exact: true }).waitFor();
    if (width >= 1050) {
      await btn("Toggle sidebar").click();
      await fits();
      await btn("Toggle sidebar").click();
    }
    await fits();
    await btn("Inventory").click();
    await btn("New product").click();
    await page.locator("textarea[name=images]").waitFor();
    await fits();
    assert.deepEqual(errors, []);
    console.log(width, "passed");
    await page.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
