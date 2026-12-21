import { Skeleton } from "./ui";
import { ImageEditor, Insights, Trend } from "./Insights";
import {
  PanelLeft,
  LayoutDashboard,
  Boxes,
  Tags,
  MessageSquare,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api, money, type Order, type Product } from "./api";
import {
  ArrowRight,
  RefreshCw,
  Package,
  ShoppingBag,
  Users,
  Wallet,
  TriangleAlert,
} from "lucide-react";

import Management, { type ManagementTab } from "./Management";
type Day = { day: string; sales_cents: number; purchases: number };
type Metrics = {
  daily: Day[];
  customers: number;
  orders: number;
  pending: number;
  awaiting_shipment: number;
  low_stock: number;
  sales_cents: number;
};
type Item = Product & { active: boolean; category_id: number };
type Inventory = { items: Item[]; total: number };
type Category = { id: number; name: string };
type Summary = Pick<
  Order,
  "currency" | "id" | "status" | "total_cents" | "created_at"
>;
type Section = ManagementTab | "Overview" | "Inventory" | "Orders";
const date = (s: string) =>
  new Date(s + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
function Chart({ days }: { days: Day[] }) {
  const [selected, select] = useState(days.length - 1);
  const peak = Math.max(1, ...days.map((d) => d.sales_cents));
  const point = days[selected];
  return (
    <section className="panel">
      <div className="row">
        <h3>Sales by order date</h3>
        <small>UTC · INR</small>
      </div>
      <div className="readout" aria-live="polite">
        {date(point.day)} · {money(point.sales_cents)} · {point.purchases}{" "}
        {point.purchases === 1 ? "purchase" : "purchases"}
      </div>
      <div className="bars">
        {days.map((d, i) => (
          <button
            key={d.day}
            aria-label={d.day + " " + money(d.sales_cents)}
            aria-pressed={selected === i}
            onClick={() => select(i)}
            onMouseEnter={() => select(i)}
            onFocus={() => select(i)}
          >
            <span
              style={{
                height: d.sales_cents
                  ? Math.max(4, (d.sales_cents / peak) * 100) + "%"
                  : "2px",
              }}
            />
          </button>
        ))}
      </div>
      <div className="row">
        <small>{date(days[0].day)}</small>
        <small>{date(days[days.length - 1].day)}</small>
      </div>
      {!days.some((d) => d.purchases) && <p>No paid orders in this period.</p>}
    </section>
  );
}
function Editor({
  item,
  categories,
  close,
  saved,
}: {
  item: Item | null;
  categories: Category[];
  close: () => void;
  saved: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body = {
      ...Object.fromEntries(d),
      active: d.has("active"),
      category_id: Number(d.get("category_id")),
      price_cents: Math.round(Number(d.get("price")) * 100),
      stock: Number(d.get("stock")),
      images: String(d.get("images"))
        .split(/\r?\n/)
        .map((v) => v.trim())
        .filter(Boolean),
    };
    const { price: _, ...payload } = body as typeof body & { price: string };
    setBusy(true);
    try {
      await api(
        item
          ? "products/" + item.id + "?expected_stock=" + item.stock
          : "products",
        item ? "PUT" : "POST",
        payload,
      );
      saved("Product saved");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function archive() {
    if (
      !item ||
      !confirm(
        `Archive ${item.name}? This hides it from the store and discards unsaved edits. Order history is preserved.`,
      )
    )
      return;
    setBusy(true);
    try {
      await api("products/" + item.id, "DELETE");
      saved("Product archived");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel stack" onSubmit={submit}>
      <h3>{item ? "Edit product" : "New product"}</h3>
      <div className="fields">
        <label>
          Name
          <input
            required
            name="name"
            defaultValue={item?.name}
            maxLength={160}
          />
        </label>
        <label>
          Slug
          <input
            required
            name="slug"
            maxLength={120}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            placeholder="canvas-tote"
            defaultValue={item?.slug}
          />
        </label>
        <label>
          Category
          <select required name="category_id" defaultValue={item?.category_id}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Price (INR)
          <input
            required
            name="price"
            type="number"
            min="0"
            step=".01"
            defaultValue={item ? item.price_cents / 100 : ""}
          />
        </label>
        <label>
          Stock
          <input
            required
            name="stock"
            type="number"
            min="0"
            defaultValue={item?.stock}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            name="active"
            defaultChecked={item?.active ?? true}
          />
          Published
        </label>
      </div>
      <label>
        Description
        <textarea
          name="description"
          required
          maxLength={4000}
          defaultValue={item?.description}
        />
      </label>
      <ImageEditor initial={item?.images ?? []} />
      {error && <p role="alert">{error}</p>}
      <div className="row flex-wrap">
        {item?.active && (
          <button type="button" disabled={busy} onClick={archive}>
            Archive product
          </button>
        )}
        <button type="button" disabled={busy} onClick={close}>
          Discard
        </button>
        <button disabled={busy} className="primary">
          Save product
        </button>
      </div>
    </form>
  );
}
const next: Record<string, string> = {
  pending: "cancelled",
  paid: "shipped",
  shipped: "delivered",
};
export default function Admin() {
  const [folded, fold] = useState(false),
    [sort, sortBy] = useState("default"),
    [lookup, find] = useState("");
  const icons = {
    Overview: LayoutDashboard,
    Inventory: Boxes,
    Orders: ShoppingBag,
    Categories: Tags,
    Customers: Users,
    Reviews: MessageSquare,
  };
  const [section, change] = useState<Section>("Overview"),
    [range, setRange] = useState(7),
    [metrics, setMetrics] = useState<Metrics>();
  const [page, setPage] = useState(1),
    [low, setLow] = useState(false),
    [q, search] = useState(""),
    [inventory, load] = useState<Inventory>(),
    [categories, setCategories] = useState<Category[]>([]),
    [editing, edit] = useState<Item | null>();
  const [orders, setOrders] = useState<Summary[]>([]),
    [detail, show] = useState<Order>(),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [statusFilter, filterOrders] = useState(""),
    [version, reload] = useState(0),
    [notice, notify] = useState("");
  function refresh() {
    reload((n) => n + 1);
  }
  function tab(s: Section, alerts = false, status = "") {
    filterOrders(status);
    sortBy("default");
    find("");
    change(s);
    show(undefined);
    edit(undefined);
    setPage(1);
    setLow(alerts);
    search("");
    notify("");
    refresh();
  }
  useEffect(() => {
    let active = true;
    fail("");
    setBusy(true);
    async function fetchSection() {
      if (section === "Overview") {
        const m = await api<Metrics>("admin/dashboard?days=" + range);
        if (active) setMetrics(m);
      }
      if (section === "Inventory") {
        const [data, c] = await Promise.all([
          api<Inventory>(
            "admin/products?page=" +
              page +
              "&low=" +
              low +
              "&q=" +
              encodeURIComponent(q),
          ),
          api<Category[]>("categories"),
        ]);
        if (active) {
          load(data);
          setCategories(c);
        }
      }
      if (section === "Orders") {
        const rows = await api<Summary[]>(
          "admin/orders?page=" +
            page +
            (statusFilter ? "&status=" + statusFilter : ""),
        );
        if (active) setOrders(rows);
      }
    }
    fetchSection()
      .catch((e) => {
        if (active) fail(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [section, range, version, page, q, low, statusFilter]);
  async function orderAction(id: number, status?: string) {
    setBusy(true);
    fail("");
    notify("");
    try {
      const order = await api<Order>(
        "admin/orders/" + id + (status ? "/status" : ""),
        status ? "PUT" : "GET",
        status ? { status } : undefined,
      );
      show(order);
      if (status) {
        notify("Order updated");
        setOrders((rows) => rows.map((r) => (r.id === id ? order : r)));
      }
    } catch (e) {
      fail((e as Error).message);
      show(undefined);
    } finally {
      setBusy(false);
    }
  }
  const pages = (more: boolean) => (
    <div className="pager">
      <button disabled={page === 1} onClick={() => setPage(page - 1)}>
        Previous
      </button>
      {page}
      <button disabled={!more} onClick={() => setPage(page + 1)}>
        Next
      </button>
    </div>
  );
  return (
    <section className={"admin" + (folded ? " folded" : "")}>
      <div className="row">
        <button
          className="fold"
          aria-label="Toggle sidebar"
          aria-expanded={!folded}
          onClick={() => fold(!folded)}
        >
          <PanelLeft size={20} />
        </button>
        <h2>Store dashboard</h2>
        {editing === undefined && !detail && (
          <button aria-label="Refresh dashboard" onClick={refresh}>
            <RefreshCw size={18} />
          </button>
        )}
      </div>
      <nav aria-label="Administration" className="tabs">
        {(
          [
            "Overview",
            "Inventory",
            "Orders",
            "Categories",
            "Customers",
            "Reviews",
          ] as Section[]
        ).map((s) => (
          <button
            key={s}
            aria-label={s}
            title={s}
            aria-current={s === section ? "page" : undefined}
            disabled={busy}
            className={"pill " + (s === section ? "selected" : "")}
            onClick={() => tab(s)}
          >
            {(() => {
              const Icon = icons[s];
              return <Icon size={17} />;
            })()}
            <span>{s}</span>
          </button>
        ))}
      </nav>
      <div className="admin-content">
        {notice && <p role="status">{notice}</p>}
        {busy ? (
          <Skeleton />
        ) : error ? (
          <p role="alert">
            {error}{" "}
            <button className="underline" onClick={refresh}>
              Reload
            </button>
          </p>
        ) : (
          <>
            {(section === "Categories" ||
              section === "Customers" ||
              section === "Reviews") && (
              <Management key={section} section={section} />
            )}
            {section === "Overview" && metrics && (
              <>
                <div className="row">
                  <h3>Performance</h3>
                  <select
                    aria-label="Sales period"
                    value={range}
                    onChange={(e) => setRange(Number(e.target.value))}
                  >
                    {[7, 30, 90].map((n) => (
                      <option value={n} key={n}>
                        Last {n} days
                      </option>
                    ))}
                  </select>
                </div>
                <div className="metrics">
                  <div>
                    <Wallet />
                    Sales · {range} days<b>{money(metrics.sales_cents)}</b>
                    <Trend daily={metrics.daily.map((d) => d.sales_cents)} />
                  </div>
                  <div>
                    <ShoppingBag />
                    All orders<b>{metrics.orders}</b>
                    <small>Paid orders</small>
                    <Trend daily={metrics.daily.map((d) => d.purchases)} />
                  </div>
                  <div>
                    <Users />
                    Customers<b>{metrics.customers}</b>
                  </div>
                  <button onClick={() => tab("Inventory", true)}>
                    <Package />
                    Low stock<b>{metrics.low_stock}</b>
                  </button>
                </div>
                <div className="dashgrid">
                  <Chart key={range} days={metrics.daily} />
                  <div className="panel">
                    <h3>Needs attention</h3>
                    <button
                      className="line"
                      onClick={() => tab("Inventory", true)}
                    >
                      <TriangleAlert size={18} />
                      {metrics.low_stock} at 5 units or fewer
                      <ArrowRight size={16} />
                    </button>
                    <button
                      className="line"
                      onClick={() => tab("Orders", false, "paid")}
                    >
                      {metrics.awaiting_shipment} ready to ship
                      <ArrowRight size={16} />
                    </button>
                    <button
                      className="line"
                      onClick={() => tab("Orders", false, "pending")}
                    >
                      {metrics.pending} awaiting payment
                      <ArrowRight size={16} />
                    </button>
                  </div>
                </div>
                <Insights />
              </>
            )}
            {section === "Inventory" &&
              inventory &&
              (editing !== undefined ? (
                <Editor
                  item={editing}
                  categories={categories}
                  close={() => tab("Inventory", low)}
                  saved={(message) => {
                    edit(undefined);
                    notify(message);
                    refresh();
                  }}
                />
              ) : (
                <>
                  <div className="row flex-wrap">
                    <form
                      key={q}
                      onSubmit={(e) => {
                        e.preventDefault();
                        search(String(new FormData(e.currentTarget).get("q")));
                        setPage(1);
                      }}
                    >
                      <input
                        name="q"
                        aria-label="Search inventory"
                        placeholder="Product name or slug"
                        defaultValue={q}
                        maxLength={100}
                      />{" "}
                      <button>Search</button>
                    </form>
                    <label>
                      <input
                        type="checkbox"
                        checked={low}
                        onChange={(e) => {
                          setLow(e.target.checked);
                          setPage(1);
                        }}
                      />{" "}
                      Low stock only
                    </label>
                    <button
                      className="primary"
                      onClick={() => {
                        edit(null);
                        notify("");
                      }}
                    >
                      New product
                    </button>
                  </div>
                  {!inventory.items.length && <p>No matching products.</p>}
                  <select
                    aria-label="Sort inventory on this page"
                    value={sort}
                    onChange={(e) => sortBy(e.target.value)}
                  >
                    <option value="default">Page order</option>
                    <option value="name">Name A–Z</option>
                    <option value="stock">Stock low first</option>
                    <option value="price">Price low first</option>
                  </select>
                  {[...inventory.items]
                    .sort((a, b) =>
                      sort === "name"
                        ? a.name.localeCompare(b.name)
                        : sort === "stock"
                          ? a.stock - b.stock
                          : sort === "price"
                            ? a.price_cents - b.price_cents
                            : 0,
                    )
                    .map((p) => (
                      <div className="line" key={p.id}>
                        <div className="grow">
                          <strong>{p.name}</strong>
                          <small>
                            {p.category.name} · {money(p.price_cents)}
                          </small>
                        </div>
                        <span className={p.stock <= 5 ? "risk" : ""}>
                          {p.active ? p.stock + " left" : "Archived"}
                        </span>
                        <button
                          className="pill"
                          onClick={() => {
                            edit(p);
                            notify("");
                            window.scrollTo(0, 0);
                          }}
                        >
                          Edit
                        </button>
                      </div>
                    ))}
                  {pages(page * 12 < inventory.total)}
                </>
              ))}
            {section === "Orders" &&
              (detail ? (
                <div className="panel stack">
                  <button
                    className="text-left"
                    onClick={() => {
                      show(undefined);
                      refresh();
                    }}
                  >
                    ← All orders
                  </button>
                  <h3>
                    Order #{detail.id} · {detail.status}
                  </h3>
                  <p>{detail.shipping_address}</p>
                  {detail.items.map((i) => (
                    <div key={i.product_id} className="row">
                      {i.quantity} × {i.product_name}
                      <b>
                        {money(
                          i.quantity * i.unit_price_cents,
                          detail.currency,
                        )}
                      </b>
                    </div>
                  ))}
                  <strong>
                    Total {money(detail.total_cents, detail.currency)}
                  </strong>
                  {next[detail.status] && (
                    <button
                      className="primary"
                      onClick={() => {
                        if (
                          confirm(
                            "Change order #" +
                              detail.id +
                              " to " +
                              next[detail.status] +
                              "?",
                          )
                        )
                          void orderAction(detail.id, next[detail.status]);
                      }}
                    >
                      {detail.status === "pending"
                        ? "Cancel order and return stock"
                        : "Mark " + next[detail.status]}
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <select
                    aria-label="Order status"
                    value={statusFilter}
                    onChange={(e) => {
                      filterOrders(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">All statuses</option>
                    {[
                      "pending",
                      "confirmed",
                      "paid",
                      "shipped",
                      "delivered",
                      "cancelled",
                      "refunded",
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                  {!orders.length && <p>No orders here yet.</p>}
                  <input
                    type="search"
                    aria-label="Find order on this page"
                    placeholder="Order ID on this page"
                    value={lookup}
                    onChange={(e) => find(e.target.value)}
                  />
                  <select
                    aria-label="Sort orders on this page"
                    value={sort}
                    onChange={(e) => sortBy(e.target.value)}
                  >
                    <option value="default">Newest first</option>
                    <option value="total">Total high first</option>
                  </select>
                  {orders
                    .filter((o) => String(o.id).includes(lookup))
                    .sort((a, b) =>
                      sort === "total" ? b.total_cents - a.total_cents : 0,
                    )
                    .map((o) => (
                      <button
                        className="line"
                        key={o.id}
                        onClick={() => orderAction(o.id)}
                      >
                        #{o.id} · {new Date(o.created_at).toLocaleDateString()}
                        <span className="ui-badge">{o.status}</span>
                        <strong>{money(o.total_cents, o.currency)}</strong>
                        <ArrowRight size={17} />
                      </button>
                    ))}
                  {pages(orders.length === 20)}
                </>
              ))}
          </>
        )}
      </div>
    </section>
  );
}
