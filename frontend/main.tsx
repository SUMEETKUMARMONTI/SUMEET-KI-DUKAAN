import { useEffect, useState, useRef, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  ArrowLeft,
  ShoppingBag,
  UserRound,
  Search,
  Plus,
  Minus,
  Trash2,
  SlidersHorizontal,
  Orbit,
  ArrowUpRight,
  Check,
  X,
  ChevronDown,
  Heart,
  Package,
  LoaderCircle,
} from "lucide-react";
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
import { DemoScreen } from "./DemoPayment";
import Payment from "./Payment";
import Admin from "./Admin";
import Reviews from "./Reviews";
import slugs from "./slugs.json";
import "./style.css";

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
const initial = {
  category: "",
  q: "",
  sort: "featured",
  page: 1,
  min_price: "",
  max_price: "",
  in_stock: "",
};
function Photo({ p, index = 0 }: { p: Product; index?: number }) {
  const i = slugs.indexOf(p.slug),
    [bad, set] = useState(false);
  if (p.images[index] && !bad)
    return (
      <img
        src={p.images[index]}
        alt={p.name}
        onError={() => set(true)}
        referrerPolicy="no-referrer"
      />
    );
  if (i < 0) return <Package size={60} />;
  return (
    <div
      className="photo"
      role="img"
      aria-label={p.name}
      style={{
        backgroundImage: "url(/" + Math.floor(i / 25) + ".png)",
        backgroundPosition:
          (i % 5) * 25 + "% " + (Math.floor(i / 5) % 5) * 25 + "%",
      }}
    />
  );
}
function App() {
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
    [gallery, setGallery] = useState(0),
    [qty, setQuantity] = useState(1);
  const [categories, setCategories] = useState<
      { name: string; slug: string }[]
    >([]),
    [f, setFilters] = useState(initial),
    [search, setSearch] = useState(""),
    [filters, setFiltersOpen] = useState(false);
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
    document.title = "SUMEET KI DUKAAN · " + title;
  }, [view]);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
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
    const params = new URLSearchParams({ page_size: "12" });
    for (const [k, v] of Object.entries(f))
      if (v !== "") params.set(k, String(v));
    Promise.all([
      api<{ items: Product[]; total: number }>("products?" + params),
      api<typeof categories>("categories"),
    ])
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
    go("shop");
    setFilters({ ...f, page: 1, ...changes });
    if (scroll) requestAnimationFrame(() => grid.current?.scrollIntoView());
    else window.scrollTo(0, 0);
  };
  const home = () => {
    setSearch("");
    setFiltersOpen(false);
    browse(initial, false);
  };
  const show = (id: number) =>
    run(async () => {
      setProduct(await api<Product>("products/" + id));
      setQuantity(1);
      setGallery(0);
      go("detail");
    });
  const bag = () =>
    !email
      ? login("cart")
      : run(async () => {
          setCart(await api<Cart>("cart"));
          go("cart");
        });
  const add = (product: Product, n: number) => {
    if (!email) {
      setProduct(product);
      setQuantity(n);
      setGallery(0);
      login("detail");
      return;
    }
    run(async () => {
      setCart(
        await api<Cart>("cart/items", "POST", {
          product_id: product.id,
          quantity: n,
        }),
      );
      setToast("Added to your bag");
    });
  };
  const update = (id: number, n: number) =>
    run(async () =>
      setCart(
        await api<Cart>(
          "cart/items/" + id,
          n ? "PUT" : "DELETE",
          n ? { quantity: n } : undefined,
        ),
      ),
    );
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
        await api("customer/wishlist/" + item.id, exists ? "DELETE" : "PUT");
        setSaved(await api<Product[]>("customer/wishlist"));
        setToast(exists ? "Removed from wishlist" : "Saved to wishlist");
      });
    }
    const next = saved.some((s) => s.id === item.id)
      ? saved.filter((s) => s.id !== item.id)
      : [...saved, item];
    setSaved(next);
    localStorage.setItem("favorites-inr", JSON.stringify(next));
  };
  const cards = (items: Product[]) => (
    <div className="cards">
      {items.map((item) => (
        <article key={item.id}>
          <button className="picture" onClick={() => show(item.id)}>
            <Photo p={item} />
          </button>
          <button
            className="heart"
            aria-label={"Save " + item.name}
            aria-pressed={saved.some((s) => s.id === item.id)}
            onClick={() => toggle(item)}
          >
            <Heart size={18} />
          </button>
          <div className="row">
            <button className="text-left" onClick={() => show(item.id)}>
              <small>{item.category.name}</small>
              <strong>{item.name}</strong>
              {money(item.price_cents)}
            </button>
            {item.stock ? (
              !admin && (
                <button
                  className="circle"
                  disabled={busy}
                  aria-label={"Add " + item.name}
                  onClick={() => add(item, 1)}
                >
                  <Plus size={19} />
                </button>
              )
            ) : (
              <small>Sold out</small>
            )}
          </div>
        </article>
      ))}
    </div>
  );
  const lines = (basket: Cart, edit = false) => (
    <>
      {basket.items.map((i) => (
        <div className="line" key={i.product_id}>
          <div>
            <strong>{i.product_name}</strong>
            {i.quantity} × {money(i.unit_price_cents, basket.currency)}
            {i.available === false && <p>Unavailable</p>}
          </div>
          {edit && (
            <div className="flex items-center gap-3">
              <button
                aria-label="Decrease"
                disabled={busy || i.quantity === 1}
                onClick={() => update(i.product_id, i.quantity - 1)}
              >
                <Minus size={16} />
              </button>
              {i.quantity}
              <button
                aria-label="Increase"
                disabled={busy}
                onClick={() => update(i.product_id, i.quantity + 1)}
              >
                <Plus size={16} />
              </button>
              <button
                aria-label="Remove"
                disabled={busy}
                onClick={() => update(i.product_id, 0)}
              >
                <Trash2 size={18} />
              </button>
            </div>
          )}
          <b>{money(i.quantity * i.unit_price_cents, basket.currency)}</b>
        </div>
      ))}
      <div className="row text-xl font-bold">
        <span>Total</span>
        {money(basket.total_cents, basket.currency)}
      </div>
    </>
  );
  const signingUp = view === "signup" || view === "admin-signup";
  const signingIn = view === "login" || view === "admin-login";
  const authTitle = {
    login: "Customer sign in",
    "admin-login": "Admin sign in",
    "forgot-password": "Send reset code",
    "reset-password": "Reset password",
  };
  return (
    <>
      <header>
        <div className="wrap bar">
          <button className="brand" onClick={home}>
            <Orbit />
            SUMEET KI DUKAAN
          </button>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              browse({ ...initial, q: search.trim() });
            }}
          >
            <Search size={19} />
            <input
              placeholder="Search products"
              aria-label="Search products"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              maxLength={100}
            />
            {search && (
              <button type="button" aria-label="Clear" onClick={home}>
                <X size={17} />
              </button>
            )}
          </form>
          <nav>
            <button aria-label="Saved items" onClick={() => go("saved")}>
              <Heart />
            </button>
            <button
              aria-label="Account"
              onClick={() =>
                email
                  ? admin
                    ? go("account")
                    : run(async () => {
                        setPanel(await api<Panel>("customer"));
                        go("account");
                      })
                  : login("shop")
              }
            >
              <UserRound />
              <span>{email ? "Account" : "Sign in"}</span>
            </button>
            {!admin && (
              <button aria-label="Shopping bag" onClick={bag}>
                <ShoppingBag />
                <b>{cart.items.reduce((n, i) => n + i.quantity, 0)}</b>
              </button>
            )}
          </nav>
        </div>
      </header>
      {toast && (
        <div role="status" className="toast">
          <Check size={17} />
          {toast}
        </div>
      )}
      {error && (
        <div className="toast warning" role="alert">
          {error}
          <button aria-label="Dismiss" onClick={() => setError("")}>
            <X />
          </button>
        </div>
      )}
      <main className="wrap">
        {view === "shop" ? (
          <>
            {!f.category &&
              !f.q &&
              f.page === 1 &&
              !f.in_stock &&
              !f.min_price &&
              !f.max_price && (
                <>
                  <aside
                    className="welcome"
                    aria-label="A welcome from Sumeet Kumar Monti"
                  >
                    <span className="portrait">
                      <img
                        src="/sumeet.png"
                        alt="Sumeet Kumar Monti"
                        width="720"
                        height="720"
                      />
                    </span>
                    <div>
                      <strong lang="hi-Latn">
                        Hamari dukaan mein aapka swagat hai! 🙏
                      </strong>
                      <p>For us, every customer is like God. ❤️</p>
                    </div>
                  </aside>
                  <section className="hero">
                    <div className="art" />
                    <div className="copy">
                      <small>THE AUDIO EDIT</small>
                      <h1>
                        Find your
                        <br />
                        sound.
                      </h1>
                      <button
                        className="primary"
                        onClick={() =>
                          browse({ ...initial, category: "audio" })
                        }
                      >
                        Shop audio <ArrowRight size={18} />
                      </button>
                    </div>
                  </section>
                </>
              )}
            <section ref={grid} className="catalog">
              <div className="row">
                <h2>
                  {f.q
                    ? "Results for “" + f.q + "”"
                    : f.category
                      ? categories.find((c) => c.slug === f.category)?.name
                      : "Shop essentials"}
                </h2>
                <div className="tools">
                  <button
                    className="pill"
                    aria-expanded={filters}
                    onClick={() => setFiltersOpen(!filters)}
                  >
                    <SlidersHorizontal size={16} />
                    Filters
                  </button>
                  <label className="pill">
                    <select
                      aria-label="Sort products"
                      value={f.sort}
                      onChange={(e) => browse({ sort: e.target.value })}
                    >
                      <option value="featured">Featured</option>
                      <option value="newest">Newest</option>
                      <option value="price_asc">Price: low to high</option>
                      <option value="price_desc">Price: high to low</option>
                      <option value="name">Name</option>
                    </select>
                    <ChevronDown size={15} />
                  </label>
                </div>
              </div>
              <div className="tabs">
                {[{ name: "All products", slug: "" }, ...categories].map(
                  (c) => (
                    <button
                      key={c.slug}
                      className={
                        "pill " + (f.category === c.slug ? "selected" : "")
                      }
                      onClick={() => browse({ category: c.slug })}
                    >
                      {c.name}
                    </button>
                  ),
                )}
              </div>
              {filters && (
                <form
                  className="filters"
                  key={JSON.stringify(f)}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const d = new FormData(e.currentTarget);
                    const cents = (key: string) =>
                      d.get(key)
                        ? String(Math.round(Number(d.get(key)) * 100))
                        : "";
                    browse({
                      min_price: cents("min"),
                      max_price: cents("max"),
                      in_stock: d.has("stock") ? "true" : "",
                    });
                  }}
                >
                  {["min", "max"].map((v, i) => (
                    <label key={v}>
                      {i ? "Maximum" : "Minimum"} ₹
                      <input
                        type="number"
                        name={v}
                        min="0"
                        step=".01"
                        defaultValue={
                          (i ? f.max_price : f.min_price)
                            ? Number(i ? f.max_price : f.min_price) / 100
                            : ""
                        }
                      />
                    </label>
                  ))}
                  <label>
                    <input
                      type="checkbox"
                      name="stock"
                      defaultChecked={!!f.in_stock}
                    />{" "}
                    In stock
                  </label>
                  <button className="primary">Apply</button>
                  <button type="button" onClick={home}>
                    Reset
                  </button>
                </form>
              )}
              {loading ? (
                <div className="loading">
                  <LoaderCircle className="animate-spin" /> Loading products
                </div>
              ) : failure ? (
                <div>
                  {failure}{" "}
                  <button className="underline" onClick={home}>
                    Retry
                  </button>
                </div>
              ) : total ? (
                cards(list)
              ) : (
                <p>
                  No matching products.{" "}
                  <button className="underline" onClick={home}>
                    Clear filters
                  </button>
                </p>
              )}
              {!loading && total > 12 && (
                <div className="pager">
                  <button
                    disabled={f.page === 1}
                    onClick={() => browse({ page: f.page - 1 })}
                  >
                    <ArrowLeft />
                  </button>
                  {f.page} / {Math.ceil(total / 12)}
                  <button
                    disabled={f.page * 12 >= total}
                    onClick={() => browse({ page: f.page + 1 })}
                  >
                    <ArrowRight />
                  </button>
                </div>
              )}
            </section>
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
                  <p>Tap a heart to save products.</p>
                )}
              </>
            )}
            {view === "detail" && p && (
              <div className="detail">
                <div>
                  <div className="picture">
                    <Photo key={gallery} p={p} index={gallery} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {p.images.map((url, i) => (
                      <button key={i} onClick={() => setGallery(i)}>
                        <img width="60" src={url} alt={"View " + (i + 1)} />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="stack">
                  <small>{p.category.name}</small>
                  <h2>{p.name}</h2>
                  <b className="text-2xl">{money(p.price_cents)}</b>
                  <p>{p.description}</p>
                  <p>{p.stock ? p.stock + " in stock" : "Sold out"}</p>
                  {!admin && !!p.stock && (
                    <>
                      <label>
                        Quantity
                        <input
                          type="number"
                          min="1"
                          max={Math.min(999, p.stock)}
                          value={qty}
                          onChange={(e) => setQuantity(Number(e.target.value))}
                        />
                      </label>
                      <button
                        disabled={
                          busy ||
                          qty < 1 ||
                          qty > p.stock ||
                          !Number.isInteger(qty)
                        }
                        className="primary"
                        onClick={() => add(p, qty)}
                      >
                        {email ? "Add to bag" : "Sign in to shop"}{" "}
                        <ShoppingBag size={18} />
                      </button>
                    </>
                  )}
                  {!admin && <button onClick={bag}>View bag</button>}
                </div>
              </div>
            )}
            {view === "admin" && admin && <Admin />}
            {view === "detail" && p && (
              <Reviews key={p.id} id={p.id} logged={!!email} admin={admin} />
            )}
            <section className="stack narrow">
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
                  <label>
                    Password
                    <input
                      type="password"
                      name="password"
                      required
                      autoComplete="new-password"
                      aria-describedby="password-hint"
                    />
                    <small id="password-hint">
                      At least 12 characters, up to 72 UTF-8 bytes.
                    </small>
                  </label>
                  <label>
                    Confirm password
                    <input
                      type="password"
                      name="confirmation"
                      required
                      autoComplete="new-password"
                    />
                  </label>
                  {view === "admin-signup" && (
                    <label>
                      Admin invite code
                      <input
                        type="password"
                        name="invite_code"
                        autoComplete="off"
                        required
                        maxLength={1024}
                      />
                    </label>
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
                    <label>
                      Password
                      {!signingIn && " · 12+ characters, up to 72 UTF-8 bytes"}
                      <input
                        name={
                          view === "reset-password"
                            ? "new_password"
                            : "password"
                        }
                        type="password"
                        required
                        minLength={12}
                        autoComplete={
                          signingIn ? "current-password" : "new-password"
                        }
                        maxLength={signingIn ? 256 : 128}
                      />
                    </label>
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
                    <button className="primary" onClick={() => history()}>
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
                <>
                  <h2>Shopping bag</h2>
                  {cart.items.length ? (
                    <>
                      {lines(cart, true)}
                      <button
                        className="primary"
                        disabled={busy || cart.items.some((i) => !i.available)}
                        onClick={() => go("checkout")}
                      >
                        Checkout <ArrowRight />
                      </button>
                    </>
                  ) : (
                    <p>Your bag is empty.</p>
                  )}
                </>
              )}
              {view === "checkout" && (
                <>
                  <h2>Checkout</h2>
                  {lines(cart)}
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      run(async () => {
                        setOrder(await api<Order>("checkout", "POST", data));
                        setCart(empty);
                        setWaiting(false);
                        go("receipt");
                      });
                    }}
                  >
                    {!!panel?.addresses.length && (
                      <label>
                        Saved addresses
                        <select
                          defaultValue=""
                          onChange={(e) => {
                            const field =
                              e.currentTarget.form?.elements.namedItem(
                                "shipping_address",
                              );
                            if (field instanceof HTMLTextAreaElement)
                              field.value = e.currentTarget.value;
                          }}
                        >
                          <option value="">Enter another address</option>
                          {panel.addresses.map((a) => (
                            <option key={a.id} value={a.shipping_address}>
                              {a.shipping_address}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Shipping address · use fictional details only
                      <textarea
                        required
                        minLength={5}
                        maxLength={1000}
                        name="shipping_address"
                      />
                    </label>
                    <p>
                      Prices are checked again when you reserve. Reservations
                      expire in 30 minutes. The QR demo confirms your order
                      without a charge or shipment.
                    </p>
                    <button disabled={busy} className="primary">
                      Reserve and continue
                    </button>
                  </form>
                </>
              )}
              {view === "orders" && (
                <>
                  <h2>Order history</h2>
                  {!orders.length && "No orders here."}
                  {orders.map((o) => (
                    <button
                      key={o.id}
                      className="line"
                      onClick={() => receipt(o.id)}
                    >
                      #{o.id} · {new Date(o.created_at).toLocaleDateString()}{" "}
                      <b>{o.status}</b>
                      {money(o.total_cents, o.currency)}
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
                <>
                  <h2>Order #{order.id}</h2>
                  <b className="capitalize">{order.status}</b>
                  {order.shipping_address}
                  {lines(order)}
                  {order.status === "confirmed" && (
                    <p>Demo order confirmed. No charge or shipment.</p>
                  )}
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
                      <Payment
                        key={order.id}
                        order={order}
                        done={() => setWaiting(true)}
                      />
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
                  <button onClick={() => receipt(order.id)}>
                    Refresh status
                  </button>
                  <button onClick={() => history()}>Order history</button>
                </>
              )}
            </section>
          </>
        )}
      </main>
      <footer className="wrap creator">
        <div className="creator-top">
          <div>
            <small>DESIGNED &amp; BUILT BY</small>
            <h2>Sumeet Kumar Monti</h2>
            <p>
              Python &amp; FastAPI Developer · Data Science · Technical Trainer
            </p>
          </div>
          <div className="profiles">
            {[
              ["Portfolio", "https://sumeet-kumar-monti.vercel.app/"],
              [
                "LinkedIn",
                "https://www.linkedin.com/in/sumeetkumarmonti932003/",
              ],
              ["GitHub", "https://github.com/SUMEETKUMARMONTI"],
            ].map(([label, url]) => (
              <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                {label}
                <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            ))}
          </div>
        </div>
        <div className="creator-base">
          <span>
            © {new Date().getFullYear()} Sumeet Kumar Monti. All rights
            reserved.
          </span>
          <span>SUMEET KI DUKAAN · INR · Demo store</span>
        </div>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  location.hash.startsWith("#demo-payment/") ? <DemoScreen /> : <App />,
);
