import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

// Use the disposable hosted smoke stack only. Never point this at a public store.
const origin = "http://127.0.0.1:10000";
const code = process.env.ADMIN_SECRET_KEY;
assert.ok(code, "The test stack must provide its ephemeral invite code");
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : "chrome",
});
try {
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
    const login = page.waitForRequest(
      (r) =>
        r.url() ===
        origin + (admin ? "/api/v1/admin/login" : "/api/v1/auth/login"),
    );
    await submit.click();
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
    console.log(correctPath + " passed");
    await page.close();
  }
} finally {
  await browser.close();
}
