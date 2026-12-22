import { useEffect, useState, useRef, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { ArrowRight, ArrowLeft } from "lucide-react";
import {
  api,
  session,
  current,
  money,
  type Product,
  type Cart,
  type Order,
  ApiError,
  loadAccount,
  validNewPassword,
  createAccount,
  accountPage,
  type SignupPage,
  accountPaths,
  signIn,
  type LoginPage,
} from "./api";
import Customer, { type Panel } from "./Customer";
import VerifyEmail from "./VerifyEmail";

import { Bag, Checkout, Receipt, Timeline } from "./Checkout";
import "./checkout.css";
import { lazy, Suspense } from "react";
import "./admin.css";
function ModuleUnavailable() {
  return (
    <p role="alert">
      This feature couldn't load. Refresh the page and sign in again. Check your
      order history before retrying a payment.
    </p>
  );
}
const unavailable = () => ({ default: ModuleUnavailable });
const Payment = lazy(() => import("./Payment").catch(unavailable));
const DemoScreen = lazy(() =>
  import("./DemoPayment")
    .then((m) => ({ default: m.DemoScreen }))
    .catch(unavailable),
);
const Admin = lazy(() => import("./Admin").catch(unavailable));
import Home from "./Home";
import { catalog, initial } from "./catalog";
import Listing from "./Listing";
import { ProductCard, ProductDetail } from "./Product";
import "@fontsource-variable/inter/wght.css";
import "./style.css";
import "./system.css";
import "./home.css";
import "./products.css";
import "./auth.css";
import "./feedback.css";
import { AuthPanel, PasswordField } from "./AuthPanel";
import { Navbar, Footer } from "./StoreShell";
import { Toast, Skeleton, EmptyState, Pagination } from "./ui";

type View =
  | "shop"
  | "detail"
  | LoginPage
  | "verify-email"
  | SignupPage
  | "forgot-password"
  | "reset-password"
  | "cart"
  | "checkout"
  | "orders"
  | "receipt"
  | "admin"
  | "account"
  | "saved";
const empty: Cart = { items: [], total_cents: 0 };
function App() {
  const [landing, setLanding] = useState(true);
  const [verification, setVerification] = useState<{
    email: string;
    portal: LoginPage;
    sentAt: number;
  }>({ email: "", portal: "login", sentAt: 0 });
  const [admin, setAdmin] = useState(false);
  const [view, setView] = useState<View>(
      () => accountPage(location.pathname) ?? "shop",
    ),
    [email, setEmail] = useState(""),
    [cart, setCart] = useState(empty),
    [p, setProduct] = useState<Product>(),
    [qty, setQuantity] = useState(1);
  const [categories, setCategories] = useState<
      { name: string; slug: string }[]
    >([]),
    [f, setFilters] = useState(initial),
    [search, setSearch] = useState("");
  const [list, setProducts] = useState<Product[]>([]),
    [total, setTotal] = useState(0),
    [loading, setLoading] = useState(true),
    [failure, setFailure] = useState("");
  const [orders, setOrders] = useState<Order[]>([]),
    [order, setOrder] = useState<Order>(),
    [opage, setOrderPage] = useState(1),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [waiting, setWaiting] = useState(false);
  const [panel, setPanel] = useState<Panel>();
  const [saved, setSaved] = useState<Product[]>(() =>
    JSON.parse(localStorage.getItem("favorites-inr") || "[]"),
  );
  const recoveryReturn = useRef<LoginPage>("login");
  const after = useRef<View>("shop"),
    grid = useRef<HTMLElement>(null);
  const go = (v: View, replace = false) => {
    const path =
      v in accountPaths ? accountPaths[v as keyof typeof accountPaths] : "/";
    if (location.pathname !== path) {
      if (replace) window.history.replaceState(null, "", path);
      else window.history.pushState(null, "", path);
    }
    setError("");
    setView(v);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const navigate = () => {
      const next = accountPage(location.pathname);
      if (next && current()) window.history.replaceState(null, "", "/");
      setView(next && !current() ? next : "shop");
      setError("");
    };
    window.addEventListener("popstate", navigate);
    return () => window.removeEventListener("popstate", navigate);
  }, []);
  useEffect(() => {
    const title =
      view === "verify-email"
        ? "Verify email"
        : view === "signup"
          ? "Customer signup"
          : view === "admin-signup"
            ? "Admin signup"
            : view === "login"
              ? "Customer sign in"
              : view === "admin-login"
                ? "Admin sign in"
                : "Everyday goods";
    const labels: Partial<Record<View, string>> = {
      detail: p?.name,
      cart: "Shopping bag",
      checkout: "Checkout",
      orders: "Order history",
      receipt: "Order details",
      saved: "Wishlist",
      account: "Your account",
      admin: "Store dashboard",
      "forgot-password": "Reset access",
      "reset-password": "Choose password",
    };
    document.title =
      "SUMEET KI DUKAAN · " +
      (labels[view] ||
        (view === "shop" && !landing ? f.q || "Products" : title));
  }, [view, p, landing, f.q]);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "Could not reach the store. Check your connection and try again."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };
  const login = (v: View) => {
    after.current = v;
    go("login");
  };
  const reset = () => {
    session(null);
    setCart(empty);
    setPanel(undefined);
    setSaved(JSON.parse(localStorage.getItem("favorites-inr") || "[]"));
    setEmail("");
    setAdmin(false);
    setOrders([]);
    setOrder(undefined);
    setWaiting(false);
  };
  useEffect(() => {
    const expired = () => {
      reset();
      after.current = "shop";
      go(admin ? "admin-login" : "login");
      setError("Session expired. Please sign in again.");
    };
    window.addEventListener("expired", expired);
    return () => window.removeEventListener("expired", expired);
  }, [admin]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2800);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    let stale = false;
    setLoading(true);
    setFailure("");
    Promise.all([catalog(f, () => stale), api<typeof categories>("categories")])
      .then(([d, c]) => {
        if (!stale) {
          setProducts(d.items);
          setTotal(d.total);
          setCategories(c);
        }
      })
      .catch((e) => {
        if (!stale) setFailure(e.message);
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [f]);
  const browse = (changes: Partial<typeof initial>, scroll = true) => {
    setLanding(!scroll);
    go("shop");
    setFilters({ ...f, page: 1, ...changes });
    if (scroll) requestAnimationFrame(() => grid.current?.scrollIntoView());
    else window.scrollTo(0, 0);
  };
  const home = () => {
    setSearch("");
    browse(initial, false);
  };
  const show = (id: number) =>
    run(async () => {
      setProduct(await api<Product>("products/" + id));
      setQuantity(1);
      go("detail");
    });
  const bag = () =>
    !email
      ? login("cart")
      : run(async () => {
          setCart(await api<Cart>("cart"));
          go("cart");
        });
  const add = (product: Product, n: number, buy = false) => {
    if (!email) {
      setProduct(product);
      setQuantity(n);
      login("detail");
      return;
    }
    run(async () => {
      const next = await api<Cart>("cart/items", "POST", {
        product_id: product.id,
        quantity: n,
      });
      setCart(next);
      if (buy) go(next.items.some((i) => !i.available) ? "cart" : "checkout");
      else setToast("Added to your bag");
    });
  };
  const history = (page = 1) =>
    run(async () => {
      setOrders(await api<Order[]>("orders?page=" + page));
      setOrderPage(page);
      go("orders");
    });
  const receipt = (id: number) =>
    run(async () => {
      setOrder(await api<Order>("orders/" + id));
      setWaiting(false);
      go("receipt");
    });
  useEffect(() => {
    if (!order || order.status !== "pending" || view !== "receipt") return;
    let live = true,
      tries = 0;
    const timer = setInterval(
      async () => {
        try {
          const d = await api<Order>("orders/" + order.id);
          if (live && d.status !== "pending") {
            setOrder(d);
            setWaiting(false);
          }
        } catch {
          clearInterval(timer);
        }
        if (++tries >= (waiting ? 10 : 360)) clearInterval(timer);
      },
      waiting ? 2000 : 5000,
    );
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [waiting, order, view]);
  const auth = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const data = Object.fromEntries(form);
    run(async () => {
      if (
        view === "reset-password" &&
        !validNewPassword(String(data.password ?? data.new_password ?? ""))
      )
        throw Error("Use at least 12 characters and at most 72 UTF-8 bytes.");
      if (view === "forgot-password" || view === "reset-password") {
        await api("auth/" + view, "POST", data);
        setToast(
          view === "forgot-password"
            ? "Check your inbox for a reset code"
            : "Password updated",
        );
        go(
          view === "forgot-password"
            ? "reset-password"
            : recoveryReturn.current,
        );
        return;
      }
      const creating = view === "signup" || view === "admin-signup";
      const portal =
        view === "admin-signup" || view === "admin-login"
          ? "admin-login"
          : "login";
      if (creating) {
        const email = await createAccount(view, form);
        setVerification({ email, portal, sentAt: Date.now() });
        go("verify-email", true);
        return;
      }
      const credentials = {
        email: String(data.email).trim(),
        password: String(data.password),
      };
      try {
        session(await signIn(portal, credentials));
        const { profile, cart } = await loadAccount();
        if (profile.role === "customer") {
          const [data, wishes] = await Promise.all([
            api<Panel>("customer"),
            api<Product[]>("customer/wishlist"),
          ]);
          setPanel(data);
          setSaved(wishes);
        }
        setAdmin(profile.role === "admin");
        setEmail(profile.email);
        setCart(cart ?? empty);
        go(profile.role === "admin" ? "admin" : after.current, true);
        setToast("Signed in");
      } catch (error) {
        session(null);
        if (error instanceof ApiError && error.verificationRequired) {
          setVerification({ email: credentials.email, portal, sentAt: 0 });
          go("verify-email", true);
          return;
        }
        throw error;
      }
    });
  };
  const toggle = (item: Product) => {
    if (email && !admin) {
      return run(async () => {
        const exists = saved.some((s) => s.id === item.id);
        const account = current();
        setSaved(
          exists ? saved.filter((s) => s.id !== item.id) : [...saved, item],
        );
        try {
          await api("customer/wishlist/" + item.id, exists ? "DELETE" : "PUT");
        } catch (e) {
          if (current() === account) setSaved(saved);
          throw e;
        }
        setToast(exists ? "Removed from wishlist" : "Saved to wishlist");
      });
    }
    const next = saved.some((s) => s.id === item.id)
      ? saved.filter((s) => s.id !== item.id)
      : [...saved, item];
    setSaved(next);
    setToast(
      next.length > saved.length
        ? "Saved on this device"
        : "Removed from wishlist",
    );
    try {
      localStorage.setItem("favorites-inr", JSON.stringify(next));
    } catch {
      setToast("Saved for this visit only");
    }
  };
  const actions = (p: Product) => ({
    p,
    busy,
    admin,
    add,
    saved: saved.some((s) => s.id === p.id),
    save: () => toggle(p),
  });
  const cards = (items: Product[]) => (
    <div className="cards">
      {items.map((item) => (
        <ProductCard
          key={item.id}
          {...actions(item)}
          show={() => show(item.id)}
        />
      ))}
    </div>
  );
  const signingUp = view === "signup" || view === "admin-signup";
  const signingIn = view === "login" || view === "admin-login";
  const authTitle = {
    login: "Customer sign in",
    "admin-login": "Admin sign in",
    "forgot-password": "Send reset code",
    "reset-password": "Reset password",
  };
  const portalPage = signingUp || view in authTitle || view === "verify-email";
  const staff =
    view.startsWith("admin-") ||
    (view === "verify-email" && verification.portal === "admin-login") ||
    ((view === "forgot-password" || view === "reset-password") &&
      recoveryReturn.current === "admin-login");
  const links = {
    busy,
    all: () => {
      setSearch("");
      browse(initial);
    },
    home,
    saved: () => go("saved"),
    orders: email && !admin ? () => history() : undefined,
    account: () =>
      email
        ? admin
          ? go("account")
          : run(async () => {
              setPanel(await api<Panel>("customer"));
              go("account");
            })
        : login("shop"),
  };
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Navbar
        {...links}
        signedIn={!!email}
        bag={admin ? undefined : bag}
        count={cart.items.reduce((n, i) => n + i.quantity, 0)}
        query={search}
        change={setSearch}
        submit={(q) => browse({ ...initial, q })}
        show={show}
      />
      {toast && <Toast>{toast}</Toast>}
      {error && <Toast dismiss={() => setError("")}>{error}</Toast>}
      <main className="wrap" id="main" key={view} tabIndex={-1}>
        {view === "shop" ? (
          <>
            {landing ? (
              <Home
                categories={categories}
                products={list}
                loading={loading}
                failure={failure}
                retry={home}
                show={show}
                cards={cards}
                shop={(category = "", sort = "featured") => {
                  setSearch("");
                  browse({ ...initial, category, sort });
                }}
              >
                <aside
                  className="welcome"
                  aria-label="A welcome from Sumeet Kumar Monti"
                >
                  <span className="portrait">
                    <img
                      src="/sumeet.webp"
                      loading="lazy"
                      decoding="async"
                      alt="Sumeet Kumar Monti"
                      width="720"
                      height="720"
                    />
                  </span>
                  <div>
                    <strong lang="hi-Latn">
                      Hamari dukaan mein aapka swagat hai!
                    </strong>
                    <p>For us, every customer is like God.</p>
                  </div>
                </aside>
              </Home>
            ) : (
              <section ref={grid} className="catalog">
                <Listing
                  filters={f}
                  categories={categories}
                  browse={browse}
                  reset={links.all}
                  total={total}
                  loading={loading}
                >
                  {loading ? (
                    <Skeleton />
                  ) : failure ? (
                    <div>
                      {failure}{" "}
                      <button
                        className="underline"
                        onClick={() => setFilters({ ...f })}
                      >
                        Retry
                      </button>
                    </div>
                  ) : total ? (
                    cards(list)
                  ) : (
                    <EmptyState title="No matching products.">
                      <button className="underline" onClick={links.all}>
                        Clear filters
                      </button>
                    </EmptyState>
                  )}
                  {!loading && !failure && total > 12 && (
                    <Pagination
                      page={f.page}
                      pages={Math.ceil(total / 12)}
                      onPage={(page) => browse({ page })}
                    />
                  )}
                </Listing>{" "}
              </section>
            )}
          </>
        ) : (
          <>
            <button
              className="back"
              onClick={() => {
                setFilters({ ...f });
                go("shop");
              }}
            >
              <ArrowLeft size={17} /> Back to shop
            </button>
            {view === "saved" && (
              <>
                <h2>Saved items</h2>
                {saved.length ? (
                  cards(saved)
                ) : (
                  <EmptyState title="Your wishlist is empty.">
                    <p>Tap a heart to save products.</p>
                    <button onClick={home}>Explore the store</button>
                  </EmptyState>
                )}
              </>
            )}
            {view === "detail" && p && (
              <ProductDetail
                key={p.id}
                {...actions(p)}
                logged={!!email}
                reviewed={!!panel?.reviews.some((r) => r.product_id === p.id)}
                onReview={(feedback) =>
                  setPanel(
                    (prev) =>
                      prev && {
                        ...prev,
                        reviews: [
                          {
                            ...feedback,
                            product_id: p.id,
                            product_name: p.name,
                          },
                          ...prev.reviews.filter((r) => r.product_id !== p.id),
                        ],
                      },
                  )
                }
                quantity={qty}
                change={setQuantity}
                bag={bag}
                cards={cards}
                hasCart={!!cart.items.length}
              />
            )}
            {view === "admin" && admin && (
              <Suspense fallback={<Skeleton />}>
                <Admin />
              </Suspense>
            )}
            <section
              className={
                ["cart", "checkout", "receipt", "orders"].includes(view)
                  ? "commerce"
                  : portalPage
                    ? "portal" + (staff ? " staff" : "")
                    : "stack narrow"
              }
            >
              {portalPage && (
                <AuthPanel admin={staff} verify={view === "verify-email"} />
              )}
              {view === "verify-email" && (
                <VerifyEmail
                  initialEmail={verification.email}
                  sentAt={verification.sentAt}
                  onLogin={() => go(verification.portal, true)}
                  onVerified={() => {
                    go(verification.portal, true);
                    setVerification({ email: "", portal: "login", sentAt: 0 });
                    setToast("Email verified. Please sign in.");
                  }}
                />
              )}
              {signingUp && (
                <form
                  key={view}
                  method="post"
                  className="stack join"
                  onSubmit={auth}
                >
                  <div>
                    <span className="join-tag">
                      {view === "signup" ? "CUSTOMER" : "INVITATION ONLY"}
                    </span>
                    <h1>
                      {view === "signup"
                        ? "Create your account"
                        : "Create an admin account"}
                    </h1>
                    <p>
                      {view === "signup"
                        ? "Save your cart and track your orders."
                        : "Use the private invite code from your store owner."}
                    </p>
                  </div>
                  <label>
                    Email address
                    <input
                      type="email"
                      autoComplete="email"
                      name="email"
                      required
                      maxLength={254}
                    />
                  </label>
                  <PasswordField
                    label="Password"
                    name="password"
                    meter
                    autoComplete="new-password"
                  />
                  <PasswordField
                    label="Confirm password"
                    name="confirmation"
                    autoComplete="new-password"
                  />
                  {view === "admin-signup" && (
                    <PasswordField
                      label="Admin invite code"
                      name="invite_code"
                      autoComplete="off"
                      maxLength={1024}
                    />
                  )}
                  <small>
                    Use an inbox you can access and a unique test password.
                  </small>
                  <button className="primary" disabled={busy}>
                    {busy
                      ? "Creating account…"
                      : view === "signup"
                        ? "Create account"
                        : "Create admin account"}{" "}
                    <ArrowRight size={18} />
                  </button>
                  <div className="join-links">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        go(view === "admin-signup" ? "admin-login" : "login")
                      }
                    >
                      Sign in instead
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        go(view === "signup" ? "admin-signup" : "signup")
                      }
                    >
                      {view === "signup" ? "Admin signup" : "Customer signup"}
                    </button>
                  </div>
                </form>
              )}
              {view in authTitle && (
                <form
                  key={view}
                  method="post"
                  className="stack join"
                  onSubmit={auth}
                >
                  <div>
                    {signingIn && (
                      <span className="join-tag">
                        {view === "admin-login"
                          ? "STORE MANAGEMENT"
                          : "CUSTOMER ACCOUNT"}
                      </span>
                    )}
                    <h1>{authTitle[view as keyof typeof authTitle]}</h1>
                    {signingIn && (
                      <p>
                        {view === "admin-login"
                          ? "Manage products, inventory and orders."
                          : "Access your shopping bag and track your orders."}
                      </p>
                    )}
                  </div>
                  {view === "reset-password" ? (
                    <label>
                      Reset code
                      <input name="token" required />
                    </label>
                  ) : (
                    <label>
                      Email
                      <input
                        name="email"
                        type="email"
                        autoComplete="username"
                        required
                      />
                    </label>
                  )}
                  {view !== "forgot-password" && (
                    <PasswordField
                      label="Password"
                      name={signingIn ? "password" : "new_password"}
                      minLength={12}
                      maxLength={signingIn ? 256 : 128}
                      autoComplete={
                        signingIn ? "current-password" : "new-password"
                      }
                      meter={!signingIn}
                    />
                  )}
                  <button disabled={busy} className="primary">
                    {signingIn
                      ? busy
                        ? "Signing in…"
                        : "Sign in"
                      : authTitle[view as keyof typeof authTitle]}
                  </button>
                  {signingIn ? (
                    <>
                      <div className="join-links">
                        <button
                          type="button"
                          onClick={() => {
                            recoveryReturn.current = view;
                            go("forgot-password");
                          }}
                        >
                          Forgot password?
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            go(view === "login" ? "signup" : "admin-signup")
                          }
                        >
                          {view === "login"
                            ? "Create an account"
                            : "Admin signup"}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          go(view === "login" ? "admin-login" : "login")
                        }
                      >
                        {view === "login"
                          ? "Admin sign in"
                          : "Customer sign in"}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => go(recoveryReturn.current)}
                    >
                      Return to sign in
                    </button>
                  )}
                </form>
              )}
              {view === "account" && (
                <>
                  <h2>Your account</h2>
                  {admin && (
                    <button className="primary" onClick={() => go("admin")}>
                      Store dashboard
                    </button>
                  )}
                  {email}
                  {!admin && panel && (
                    <>
                      <button onClick={() => go("saved")}>
                        Wishlist ({saved.length})
                      </button>
                      <Customer
                        panel={panel}
                        update={setPanel}
                        show={show}
                        signedOut={() => {
                          reset();
                          login("shop");
                          setToast("Password changed. Sign in again.");
                        }}
                      />
                    </>
                  )}
                  {!admin && (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => history()}
                    >
                      Order history
                    </button>
                  )}
                  <button
                    onClick={() =>
                      run(async () => {
                        try {
                          await api("auth/logout", "POST", {
                            refresh_token: current()?.refresh_token,
                          });
                        } finally {
                          reset();
                          home();
                        }
                      })
                    }
                  >
                    Sign out
                  </button>
                </>
              )}
              {view === "cart" && (
                <Bag
                  cart={cart}
                  busy={busy}
                  shop={home}
                  next={() => go("checkout")}
                  change={(line, n, done) =>
                    run(async () => {
                      const account = current();
                      if (n > 0)
                        setCart({
                          ...cart,
                          total_cents:
                            cart.total_cents +
                            (n - line.quantity) * line.unit_price_cents,
                          items: cart.items.map((i) =>
                            i.product_id === line.product_id
                              ? { ...i, quantity: n }
                              : i,
                          ),
                        });
                      try {
                        setCart(
                          await api<Cart>(
                            "cart/items/" + line.product_id,
                            n ? "PUT" : "DELETE",
                            n ? { quantity: n } : undefined,
                          ),
                        );
                        if (n) setToast("Quantity updated");
                      } catch (e) {
                        if (current() === account) setCart(cart);
                        throw e;
                      }
                      done?.();
                    })
                  }
                  restore={(line, done) =>
                    run(async () => {
                      setCart(
                        await api<Cart>("cart/items", "POST", {
                          product_id: line.product_id,
                          quantity: line.quantity,
                        }),
                      );
                      setToast("Item restored");
                      done();
                    })
                  }
                />
              )}
              {view === "checkout" && (
                <Checkout
                  cart={cart}
                  addresses={panel?.addresses ?? []}
                  busy={busy}
                  reserve={(shipping_address) =>
                    run(async () => {
                      setOrder(
                        await api<Order>("checkout", "POST", {
                          shipping_address,
                        }),
                      );
                      setCart(empty);
                      setWaiting(false);
                      go("receipt");
                    })
                  }
                />
              )}
              {view === "orders" && (
                <>
                  <h2>Order history</h2>
                  {!orders.length && (
                    <EmptyState title="No orders here.">
                      <button onClick={home}>Browse products</button>
                    </EmptyState>
                  )}
                  {orders.map((o) => (
                    <button
                      key={o.id}
                      className="history-card"
                      onClick={() => receipt(o.id)}
                    >
                      <span className="row">
                        #{o.id} · {new Date(o.created_at).toLocaleDateString()}{" "}
                        <b>{o.status}</b>
                        {money(o.total_cents, o.currency)}
                      </span>
                      <Timeline status={o.status} />
                    </button>
                  ))}
                  <div className="row">
                    <button
                      disabled={opage === 1}
                      onClick={() => history(opage - 1)}
                    >
                      Previous
                    </button>
                    <button
                      disabled={orders.length < 20}
                      onClick={() => history(opage + 1)}
                    >
                      Next
                    </button>
                  </div>
                </>
              )}
              {view === "receipt" && order && (
                <Receipt order={order}>
                  {" "}
                  {order.status === "delivered" &&
                    order.items.map((i) => (
                      <button
                        key={i.product_id}
                        onClick={() => show(i.product_id)}
                      >
                        Review {i.product_name}
                      </button>
                    ))}
                  {order.status === "pending" &&
                    (waiting ? (
                      <p>Waiting for payment confirmation…</p>
                    ) : (
                      <Suspense fallback={<Skeleton />}>
                        <Payment
                          key={order.id}
                          order={order}
                          done={() => setWaiting(true)}
                        />
                      </Suspense>
                    ))}
                  {order.status === "pending" && !waiting && (
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Cancel this pending order and release its stock?",
                          )
                        )
                          void run(async () => {
                            setOrder(
                              await api<Order>(
                                "orders/" + order.id + "/cancel",
                                "POST",
                              ),
                            );
                            setToast("Order cancelled");
                            setFilters({ ...f });
                          });
                      }}
                    >
                      Cancel order
                    </button>
                  )}
                  <button disabled={busy} onClick={() => receipt(order.id)}>
                    Refresh status
                  </button>
                  <button disabled={busy} onClick={() => history()}>
                    Order history
                  </button>
                </Receipt>
              )}
            </section>
          </>
        )}
      </main>
      <Footer {...links} />
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  location.hash.startsWith("#demo-payment/") ? (
    <Suspense fallback={<Skeleton />}>
      <DemoScreen />
    </Suspense>
  ) : (
    <App />
  ),
);
