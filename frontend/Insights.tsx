import { useEffect, useState } from "react";
import { api, money, type Order } from "./api";
import { UploadCloud, TrendingUp, TrendingDown, Minus } from "lucide-react";

export function Trend({ daily }: { daily: number[] }) {
  const n = Math.floor(daily.length / 2);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const before = sum(daily.slice(-2 * n, -n)),
    now = sum(daily.slice(-n));
  const Icon =
    now === before ? Minus : now > before ? TrendingUp : TrendingDown;
  return (
    <small className="trend">
      <Icon size={16} />
      {before
        ? Math.round(((now - before) / before) * 100) + "%"
        : now
          ? "New activity"
          : "No change"}{" "}
      · last {n} vs prior {n} days
    </small>
  );
}
function Bars({
  title,
  values,
}: {
  title: string;
  values: Map<string, number>;
}) {
  const rows = [...values.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <div className="panel">
      <h3>{title}</h3>
      {!rows.length && <p>No matching orders yet.</p>}
      {rows.map(([label, count]) => (
        <div className="mini-bar" key={label}>
          <span>{label}</span>
          <meter value={count} min={0} max={rows[0][1]} />
          <b>{count}</b>
        </div>
      ))}
    </div>
  );
}
export function Insights() {
  const [orders, set] = useState<Order[]>([]),
    [products, save] = useState(new Map<string, number>()),
    [error, fail] = useState(false);
  useEffect(() => {
    let active = true;
    async function read() {
      const rows = await api<Order[]>("admin/orders?page=1");
      if (!active) return;
      set(rows);
      const sales = new Map<string, number>();
      for (const o of rows
        .filter((r) => ["paid", "shipped", "delivered"].includes(r.status))
        .slice(0, 5)) {
        if (!active) return;
        const order = await api<Order>("admin/orders/" + o.id);
        for (const i of order.items)
          sales.set(
            i.product_name,
            (sales.get(i.product_name) || 0) + i.quantity,
          );
      }
      if (active) save(sales);
    }
    void read().catch(() => {
      if (active) fail(true);
    });
    return () => {
      active = false;
    };
  }, []);
  const counts = new Map<string, number>();
  orders.forEach((o) => counts.set(o.status, (counts.get(o.status) || 0) + 1));
  return (
    <section>
      <h3>Recent activity</h3>
      <small>
        Latest {orders.length} orders · Product units from up to five paid or
        fulfilled orders in this sample
      </small>
      {error ? (
        <p role="alert">Recent activity unavailable.</p>
      ) : (
        <>
          <div className="dashgrid">
            <Bars title="Orders by status" values={counts} />
            <Bars title="Top products" values={products} />
          </div>
          {orders.slice(0, 4).map((o) => (
            <div className="line" key={o.id}>
              #{o.id}
              <span className="ui-badge">{o.status}</span>
              <b>{money(o.total_cents, o.currency)}</b>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
export function ImageEditor({ initial }: { initial: string[] }) {
  const [text, set] = useState(initial.join("\n")),
    [file, choose] = useState<File>(),
    [src, preview] = useState(""),
    [message, note] = useState("");
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    preview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  function pick(f?: File) {
    if (
      !f ||
      !["image/jpeg", "image/png", "image/webp"].includes(f.type) ||
      f.size > 5000000
    ) {
      note("Choose a PNG, JPEG or WebP under 5 MB.");
      return;
    }
    choose(f);
    note("Local preview only. Add a hosted URL below to save this image.");
  }
  return (
    <div className="asset-editor">
      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const url = e.dataTransfer
            .getData("text/uri-list")
            .split("\n")[0]
            ?.trim();
          if (url?.startsWith("https://")) set((text + "\n" + url).trim());
          else pick(e.dataTransfer.files[0]);
        }}
      >
        <UploadCloud />
        Drop a hosted image link or choose a file for preview
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => pick(e.target.files?.[0])}
        />
      </label>
      <small role="status">{message}</small>
      <label>
        Image URLs · one per line, up to 12
        <textarea
          name="images"
          value={text}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <div>
        {[
          src,
          ...text
            .split("\n")
            .map((s) => s.trim())
            .filter((s) => /^https:\/\//.test(s))
            .slice(0, 12),
        ]
          .filter(Boolean)
          .map((s, i) => (
            <img
              key={i}
              loading="lazy"
              alt={"Preview " + (i + 1)}
              src={s}
              referrerPolicy="no-referrer"
            />
          ))}
      </div>
    </div>
  );
}
