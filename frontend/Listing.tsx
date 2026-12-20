import { useState, type ReactNode } from "react";
import { LayoutGrid, List, SlidersHorizontal } from "lucide-react";
import { initial, type Filters } from "./catalog";
import { Button, Select, Input } from "./ui";
import { money } from "./api";

type Props = {
  filters: Filters;
  categories: { name: string; slug: string }[];
  browse: (f: Partial<Filters>) => void;
  reset: () => void;
  total: number;
  loading: boolean;
  children: ReactNode;
};
function Sidebar({
  filters: f,
  categories,
  browse,
  reset,
}: Omit<Props, "children" | "total" | "loading">) {
  const [low, min] = useState(
    f.min_price ? String(Number(f.min_price) / 100) : "",
  );
  const [high, max] = useState(
    f.max_price ? String(Number(f.max_price) / 100) : "",
  );
  const inverted = !!high && Number(low) > Number(high);
  const ceiling = Math.max(
    25000,
    Math.ceil(Number(low)),
    Math.ceil(Number(high)),
  );
  const cents = (s: string) => (s ? String(Math.round(Number(s) * 100)) : "");
  return (
    <form
      id="refine"
      className="refine"
      onSubmit={(e) => {
        e.preventDefault();
        if (inverted) return;
        const data = new FormData(e.currentTarget);
        browse({
          min_price: cents(low),
          max_price: cents(high),
          category: String(data.get("category")),
          in_stock: data.has("stock") ? "true" : "",
          rating: String(data.get("stars")),
        });
      }}
    >
      <div className="row">
        <strong>Filters</strong>
        <button type="button" onClick={reset}>
          Reset
        </button>
      </div>
      <Select label="Category" name="category" defaultValue={f.category}>
        <option value="">All products</option>
        {categories.map((c) => (
          <option key={c.slug} value={c.slug}>
            {c.name}
          </option>
        ))}
      </Select>
      <fieldset>
        <legend>Price range</legend>
        <div className="price-fields">
          <Input
            type="number"
            label="Min ₹"
            min={0}
            max={21474836.47}
            step=".01"
            value={low}
            placeholder="0"
            onChange={(e) => min(e.target.value)}
          />
          <Input
            type="number"
            label="Max ₹"
            min={0}
            max={21474836.47}
            step=".01"
            value={high}
            placeholder="Any"
            onChange={(e) => max(e.target.value)}
          />
        </div>
        <input
          aria-label="Maximum price"
          type="range"
          min="0"
          max={ceiling}
          step="1"
          value={high || ceiling}
          onChange={(e) => max(e.target.value)}
        />
        {inverted ? (
          <small role="alert">Minimum exceeds maximum.</small>
        ) : (
          <small>
            {high ? "Up to " + money(Number(high) * 100) : "All prices"}
          </small>
        )}
      </fieldset>
      <Select label="Customer rating" name="stars" defaultValue={f.rating}>
        <option value="">All ratings</option>
        {[4, 3, 2, 1].map((n) => (
          <option key={n} value={n}>
            {n} stars & above
          </option>
        ))}
      </Select>
      <label>
        <input type="checkbox" name="stock" defaultChecked={!!f.in_stock} /> In
        stock only
      </label>
      <Button type="submit" disabled={inverted}>
        Apply filters
      </Button>
    </form>
  );
}
export default function Listing(props: Props) {
  const { filters: f, browse, categories, total, children, loading } = props;
  const [list, set] = useState(false),
    [open, toggle] = useState(false);
  return (
    <div className="listing">
      <div className="listing-head">
        <div>
          <h2>
            {f.q
              ? "Results for “" + f.q + "”"
              : categories.find((c) => c.slug === f.category)?.name ||
                "All products"}
          </h2>
          <small role="status">
            {loading
              ? "Finding products…"
              : total + " " + (total === 1 ? "product" : "products")}
          </small>
        </div>
        <div className="layout-tools">
          <button
            className="filter-switch"
            aria-controls="refine"
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            <SlidersHorizontal size={16} /> Filters
          </button>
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
          <button
            aria-label="Grid view"
            aria-pressed={!list}
            onClick={() => set(false)}
          >
            <LayoutGrid size={18} />
          </button>
          <button
            aria-label="List view"
            aria-pressed={list}
            onClick={() => set(true)}
          >
            <List size={18} />
          </button>
        </div>
      </div>
      <div className={"catalog-body" + (open ? " expanded" : "")}>
        <Sidebar {...props} key={JSON.stringify(f)} />
        <div className={list ? "results as-list" : "results"}>{children}</div>
      </div>
    </div>
  );
}
