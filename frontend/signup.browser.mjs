import jsQR from "jsqr";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

// Use the disposable Compose stack only. Never point this at a public store.
const origin = "http://127.0.0.1:5173";
const code = process.env.ADMIN_SECRET_KEY;
assert.ok(code, "The test stack must provide its ephemeral invite code");
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : "chrome",
});
try {
  let buyerEmail = "";
  for (const admin of [false, true]) {
    const page = await browser.newPage({
      viewport: admin
        ? { width: 390, height: 844 }
        : { width: 1360, height: 860 },
    });
    page.setDefaultTimeout(15000);
    const btn = (name) => page.getByRole("button", { name, exact: true });
    const field = (name) => page.locator('input[name="' + name + '"]');
    const path = admin ? "/admin/signup" : "/signup";
    const password = randomUUID();
    const email = randomUUID() + "@example.com";
    if (!admin) buyerEmail = email;
    await page.goto(origin + path);
    await page.reload();
    const submit = btn(admin ? "Create admin account" : "Create account");
    await submit.waitFor();
    assert.equal(await field("invite_code").count(), Number(admin));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await field("password").fill(password);
    await btn("Show password").click();
    assert.equal(await field("password").getAttribute("type"), "text");
    await btn("Hide password").click();
    assert.equal(await field("password").getAttribute("type"), "password");
    await page.getByRole("meter").waitFor();
    await btn(admin ? "Customer signup" : "Admin signup").click();
    await page.goBack();
    await submit.waitFor();
    assert.equal(await field("password").inputValue(), "");
    await field("email").fill(email);
    await field("password").fill(password);
    await field("confirmation").fill(password + "x");
    if (admin) await field("invite_code").fill(randomUUID());
    await submit.click();
    await page.getByText("Passwords do not match.", { exact: true }).waitFor();
    await field("confirmation").fill(password);
    if (admin) {
      await submit.click();
      await page.getByText("Invalid invite code", { exact: true }).waitFor();
      await field("invite_code").fill(code);
    }
    await submit.click();
    const first = page.getByLabel("Digit 1", { exact: true });
    await first.waitFor();
    assert.equal(page.url(), origin + "/verify-email");
    assert.equal(await page.getByLabel(/^Digit [1-6]$/).count(), 6);
    assert.equal(
      await page.getByRole("button", { name: /Resend in/ }).isDisabled(),
      true,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await btn("Verify email").click();
    await page.getByText("Enter all six digits.").waitFor();

    const otp = await readCode(email);
    await btn("Return to sign in").click();
    assert.equal(page.url(), origin + (admin ? "/admin/login" : "/login"));
    await field("email").fill(email);
    await field("password").fill(password);
    await btn("Sign in").click();
    await first.waitFor();
    assert.equal(page.url(), origin + "/verify-email");
    assert.equal(await field("password").count(), 0);
    await btn("Resend code").click();
    await page
      .getByText("Please wait before requesting another code.")
      .waitFor();
    assert.ok(
      await page.getByRole("button", { name: /Resend in/ }).isDisabled(),
    );
    await first.focus();
    await page.keyboard.insertText(
      String((Number(otp) + 1) % 1000000).padStart(6, "0"),
    );
    await btn("Verify email").click();
    await page.getByText("Incorrect verification code.").waitFor();
    await first.focus();
    if (admin) {
      await first.evaluate((node, value) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", value);
        node.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
      }, otp);
    } else {
      assert.equal(await first.inputValue(), "");
      await page.keyboard.type(otp[0]);
      await page.keyboard.press("Backspace");
      await page.keyboard.type(otp);
    }
    await btn("Verify email").click();
    await page
      .getByText("Email verified. Please sign in.", { exact: true })
      .waitFor();
    console.log("Verified six digits via Mailpit");
    await field("email").fill(email);
    await field("password").fill(password);
    const login = page.waitForRequest(
      (r) =>
        r.url() ===
        origin + (admin ? "/api/v1/admin/login" : "/api/v1/auth/login"),
    );
    await btn("Sign in").click();
    const payload = (await login).postDataJSON();
    assert.deepEqual(Object.keys(payload).sort(), ["email", "password"]);
    await page.getByText("Signed in", { exact: true }).waitFor();
    assert.equal(page.url(), origin + "/");
    if (admin)
      await page.getByRole("heading", { name: "Store dashboard" }).waitFor();
    else {
      await btn("Account").click();
      await btn("Order history").waitFor();
    }
    if (!admin) {
      await field("display_name").fill("Riya");
      await btn("Save profile").click();
      await page.getByText("Profile saved").waitFor();
      await page.getByText("Saved addresses (0)").click();
      await page.locator("textarea").fill("12 Market Street, Pune");
      await btn("Add address").click();
      await page.getByText("Address saved").waitFor();
      await btn("Back to shop").click();
      await page.locator(".heart").first().click();
      await page.getByText("Saved to wishlist").waitFor();
      await btn("Account").click();
      await btn("Wishlist (1)").waitFor();
    }
    console.log(path + " passed");
    if (admin) await btn("Account").click();
    await btn("Sign out").click();
    await btn("Sign out").waitFor({ state: "detached" });
    const correctPath = admin ? "/admin/login" : "/login";
    const wrongPath = admin ? "/login" : "/admin/login";
    await page.goto(origin + wrongPath);
    await page.reload();
    const fillLogin = async () => {
      await field("email").fill(email);
      await field("password").fill(password);
      await btn("Sign in").click();
    };
    await fillLogin();
    await page
      .getByText("Use the other sign-in page for this account.", {
        exact: true,
      })
      .waitFor();
    assert.equal(page.url(), origin + wrongPath);
    await btn(admin ? "Admin sign in" : "Customer sign in").click();
    assert.equal(page.url(), origin + correctPath);
    assert.equal(await field("password").inputValue(), "");
    await page.reload();
    await btn("Forgot password?").click();
    await btn("Return to sign in").click();
    assert.equal(page.url(), origin + correctPath);
    await fillLogin();
    await page.getByText("Signed in", { exact: true }).waitFor();
    assert.equal(page.url(), origin + "/");
    if (admin)
      await page.getByRole("heading", { name: "Store dashboard" }).waitFor();
    else {
      await btn("Account").click();
      await btn("Order history").waitFor();
    }
    if (!admin) {
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await field("display_name").inputValue(), "Riya");
      await btn("Wishlist (1)").click();
      await page.locator('button[aria-label^="Add "]:enabled').first().click();
      await page.getByText("Added to your bag").waitFor();
      await btn("Shopping bag").click();
      await btn("Increase").click();
      await btn("Decrease").click();
      await btn("Remove").click();
      await btn("Undo").click();
      await page.getByPlaceholder("Enter code").fill("DEMO");
      await btn("Apply").click();
      await page.getByText(/No coupons are active/).waitFor();
      await btn("Checkout").click();
      await btn("12 Market Street, Pune").click();
      assert.equal(
        await page.locator("textarea").inputValue(),
        "12 Market Street, Pune",
      );
      await btn("Back to shop").click();
      await page.locator(".product-tile .picture").first().click();
      await btn("Buy now").click();
      await btn("12 Market Street, Pune").click();
      await btn("Continue to payment").click();
      await btn("Review order").click();
      await btn("Reserve and continue").click();
      await page.locator(".demo-pay > svg").first().waitFor();
      const link = page.getByRole("link", { name: "Open demo on this device" });
      const url = await link.getAttribute("href");
      assert.equal(new URL(url).origin, origin);
      assert.match(
        new URL(url).hash,
        /^#demo-payment\/INR\/\d+\/\d+\/[a-f0-9]{64}$/,
      );
      const pixels = await page
        .locator(".demo-pay > svg")
        .evaluate(async (svg) => {
          const image = new Image();
          image.src =
            "data:image/svg+xml;charset=utf-8," +
            encodeURIComponent(new XMLSerializer().serializeToString(svg));
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 300;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, 300, 300);
          ctx.drawImage(image, 0, 0, 300, 300);
          return Array.from(ctx.getImageData(0, 0, 300, 300).data);
        });
      assert.equal(jsQR(Uint8ClampedArray.from(pixels), 300, 300)?.data, url);
      console.log("Checkout QR decoded");
      const popup = page.waitForEvent("popup");
      await link.click();
      const demo = await popup;
      await demo.getByRole("button", { name: "Simulate payment" }).click();
      await demo.getByText("Order confirmed").waitFor();
      await demo.close();
      await page
        .getByText("confirmed", { exact: true })
        .waitFor({ timeout: 15000 });
      await page
        .getByRole("heading", { name: "Demo order confirmed" })
        .waitFor();
      await page
        .getByLabel("Order progress")
        .getByText("Demo confirmed")
        .waitFor();
      await btn("Order history").click();
      await page.getByText("confirmed", { exact: true }).waitFor();
      await btn("Account").click();
      await page.getByText("Change password", { exact: true }).click();
      const replacement = randomUUID();
      await field("current_password").fill(password);
      await field("new_password").fill(replacement);
      await field("confirmation").fill(replacement);
      await btn("Update password").click();
      await btn("Sign in").waitFor();
      assert.equal(page.url(), origin + "/login");
      console.log("Customer panel passed");
    }
    if (admin) {
      await page.getByLabel("Sales period").selectOption("30");
      await btn("Inventory").click();
      await btn("New product").waitFor();
      await page.getByLabel("Low stock only").check();
      await btn("Orders").click();
      await page
        .locator("button.line")
        .filter({ hasText: "confirmed" })
        .first()
        .waitFor();
      await btn("Categories").click();
      const slug = "test-" + randomUUID();
      await field("name").fill("Test category");
      await field("slug").fill(slug);
      await btn("Create category").click();
      const row = page.locator(".manage-row").filter({ hasText: slug });
      await row.getByText("Edit", { exact: true }).click();
      await field("name").fill("Updated category");
      await btn("Update category").click();
      await row.getByText("Updated category").waitFor();
      page.once("dialog", (dialog) => dialog.accept());
      await row.getByText("Delete", { exact: true }).click();
      await page.getByText("Category deleted").waitFor();
      await btn("Customers").click();
      await field("q").fill(buyerEmail);
      await btn("Find customer").click();
      const buyer = page.locator(".manage-row").filter({ hasText: buyerEmail });
      for (const action of ["Block", "Unblock"]) {
        page.once("dialog", (dialog) => dialog.accept());
        await buyer.getByText(action, { exact: true }).click();
      }
      await page.getByText("Access restored").waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await btn("Reviews").click();
      await page.getByLabel("Review visibility").selectOption("true");
      await page.getByText("No matching reviews.").waitFor();
      await checkReceipt(buyerEmail);
      console.log("Admin panel passed");
    }
    console.log(correctPath + " passed");
    await page.close();
  }
} finally {
  await browser.close();
}

async function readCode(email) {
  const inbox = "http://127.0.0.1:8025/api/v1";
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = await (await fetch(inbox + "/messages")).json();
    const message = list.messages.find((m) =>
      m.To.some((recipient) => recipient.Address === email),
    );
    if (message) {
      const detail = await (
        await fetch(inbox + "/message/" + message.ID)
      ).json();
      const digits = detail.Text.match(/signup code is ([0-9]{6})/);
      assert.ok(digits, "No six-digit signup code in the test inbox");
      return digits[1];
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw Error("No verification message reached the test inbox");
}

async function checkReceipt(email) {
  const inbox = "http://127.0.0.1:8025/api/v1";
  for (let attempt = 0; attempt < 50; attempt++) {
    const list = await (await fetch(inbox + "/messages")).json();
    const messages = list.messages.filter(
      (m) =>
        m.Subject.includes("confirmed") &&
        m.To.some((r) => r.Address === email),
    );
    if (messages.length) {
      assert.equal(messages.length, 1);
      const detail = await (
        await fetch(inbox + "/message/" + messages[0].ID)
      ).json();
      assert.match(detail.Text, /No money was charged/);
      console.log("Customer receipt delivered to Mailpit");
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw Error("Missing demo order confirmation");
}
