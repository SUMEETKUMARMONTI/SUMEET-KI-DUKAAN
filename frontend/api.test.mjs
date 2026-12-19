import test from "node:test";
import assert from "node:assert/strict";
import {
  createAccount,
  accountPage,
  signIn,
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

test("signup routes resolve independently of API and unknown paths", () => {
  assert.equal(accountPage("/signup"), "signup");
  assert.equal(accountPage("/admin/signup/"), "admin-signup");
  assert.equal(accountPage("/api/v1/admin/signup"), null);
  assert.equal(accountPage("/"), null);
});

function signupForm() {
  const form = new FormData();
  form.set("email", " shopper@example.com ");
  form.set("password", "local-demo-only");
  form.set("confirmation", "local-demo-only");
  return form;
}

test("customer signup cannot send role, confirmation or invite fields", async (t) => {
  const form = signupForm();
  form.set("role", "admin");
  form.set("invite_code", "ignored");
  const post = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ role: "customer" }, { status: 201 }),
  );
  const credentials = await createAccount("signup", form);
  assert.deepEqual(credentials, {
    email: "shopper@example.com",
    password: "local-demo-only",
  });
  const [url, request] = post.mock.calls[0].arguments;
  assert.equal(url, "/api/v1/auth/register");
  assert.equal(request.method, "POST");
  assert.deepEqual(JSON.parse(request.body), credentials);
});

test("invite is confined to admin signup and never passed into login", async (t) => {
  const form = signupForm();
  const invite = crypto.randomUUID();
  form.set("invite_code", invite);
  const post = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ role: "admin" }, { status: 201 }),
  );
  const credentials = await createAccount("admin-signup", form);
  const [url, request] = post.mock.calls[0].arguments;
  assert.equal(url, "/api/v1/admin/signup");
  assert.equal(request.method, "POST");
  assert.deepEqual(credentials, {
    email: "shopper@example.com",
    password: "local-demo-only",
  });
  assert.deepEqual(JSON.parse(request.body), {
    ...credentials,
    invite_code: invite,
  });
});

test("signup rejects invalid data locally and surfaces a denied invite", async (t) => {
  const form = signupForm();
  const post = t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { error: { message: "Invalid invite code" } },
      { status: 403 },
    ),
  );
  await assert.rejects(createAccount("admin-signup", form), /invite code/);
  form.set("confirmation", "mismatch");
  await assert.rejects(createAccount("signup", form), /do not match/);
  form.set("password", "short");
  await assert.rejects(createAccount("signup", form), /12 characters/);
  assert.equal(post.mock.callCount(), 0);
  const invalid = signupForm();
  invalid.set("invite_code", crypto.randomUUID());
  await assert.rejects(
    createAccount("admin-signup", invalid),
    /Invalid invite code/,
  );
  assert.equal(post.mock.callCount(), 1);
});

test("login paths select the endpoint and send only credentials", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, JSON.parse(options.body)]);
    return Response.json(pair);
  });
  const credentials = {
    email: "demo@example.com",
    password: crypto.randomUUID(),
  };
  for (const [path, role, endpoint] of [
    ["/login", "login", "auth/login"],
    ["/admin/login/", "admin-login", "admin/login"],
  ]) {
    assert.equal(accountPage(path), role);
    await signIn(role, {
      ...credentials,
      role: "admin",
      invite_code: "ignored",
    });
    assert.deepEqual(calls.at(-1), ["/api/v1/" + endpoint, credentials]);
  }
});
