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
