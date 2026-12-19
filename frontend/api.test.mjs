import test from "node:test";
import assert from "node:assert/strict";
import {
  loadAccount,
  api,
  money,
  session,
  current,
  validNewPassword,
} from "./api.ts";
test("new passwords count Unicode characters and UTF-8 bytes", () => {
  assert.equal(validNewPassword("a".repeat(11)), false);
  assert.equal(validNewPassword("a".repeat(12)), true);
  assert.equal(validNewPassword("🚀".repeat(11)), false);
  assert.equal(validNewPassword("🚀".repeat(18)), true);
  assert.equal(validNewPassword("🚀".repeat(18) + "a"), false);
});
const pair = { access_token: "access", refresh_token: "refresh" };
test("money uses Indian grouping and paise", () =>
  assert.equal(money(12345678), "₹1,23,456.78"));
test("concurrent 401s share one rotation and retry with the replacement", async (t) => {
  session(pair);
  let rotations = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("auth/refresh")) {
      rotations++;
      assert.deepEqual(JSON.parse(options.body), { refresh_token: "refresh" });
      return Response.json({ access_token: "new", refresh_token: "rotated" });
    }
    return options.headers.Authorization === "Bearer new"
      ? Response.json({ ok: true })
      : new Response(null, { status: 401 });
  });
  const rows = await Promise.all([api("cart"), api("orders")]);
  assert.deepEqual(rows, [{ ok: true }, { ok: true }]);
  assert.equal(rotations, 1);
  assert.equal(current().refresh_token, "rotated");
  session(null);
});
test("expired sessions are cleared on failed refresh", async (t) => {
  session(pair);
  const events = [];
  globalThis.window = { dispatchEvent: (e) => events.push(e.type) };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { message: "Expired" } }, { status: 401 }),
  );
  try {
    await assert.rejects(api("cart"), /Expired/);
    assert.equal(current(), null);
    assert.deepEqual(events, ["expired"]);
  } finally {
    delete globalThis.window;
  }
});
test("propagates API errors and handles empty responses", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, options) =>
    options.method === "DELETE"
      ? new Response(null, { status: 204 })
      : Response.json({ error: { message: "Out of stock" } }, { status: 409 }),
  );
  await assert.rejects(api("checkout", "POST", {}), /Out of stock/);
  assert.equal(await api("products/1", "DELETE"), undefined);
});

test("a late unauthorized write never retries under another account", async (t) => {
  session(pair);
  const replacement = { access_token: "other", refresh_token: "other-refresh" };
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    session(null);
    session(replacement);
    return new Response(null, { status: 401 });
  });
  try {
    await assert.rejects(
      api("cart/items", "POST", { product_id: 2, quantity: 1 }),
      /Session changed/,
    );
    assert.equal(fetchMock.mock.callCount(), 1);
    assert.equal(current(), replacement);
  } finally {
    session(null);
  }
});

test("only customer sessions fetch a personal cart", async (t) => {
  let role = "admin";
  const calls = [];
  const cart = { items: [], total_cents: 0 };
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    return Response.json(
      url.endsWith("/auth/me") ? { role, email: "test@example.com" } : cart,
    );
  });
  session(pair);
  assert.equal((await loadAccount()).cart, null);
  assert.deepEqual(calls, ["/api/v1/auth/me"]);
  role = "customer";
  assert.deepEqual((await loadAccount()).cart, cart);
  assert.deepEqual(calls.slice(1), ["/api/v1/auth/me", "/api/v1/cart"]);
  session(null);
});
