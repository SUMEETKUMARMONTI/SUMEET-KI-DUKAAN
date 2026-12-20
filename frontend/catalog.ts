import { api, type Product } from "./api";
export const initial = {
  category: "",
  q: "",
  sort: "featured",
  page: 1,
  min_price: "",
  max_price: "",
  in_stock: "",
  rating: "",
};
export type Filters = typeof initial;
type Page = { items: Product[]; total: number };
export type Listing = {
  average: number | null;
  total: number;
  items: { id: number; body: string; rating: number; created_at: string }[];
};
const summaries = new Map<number, { until: number; data: Promise<Listing> }>();
export function invalidateRating(id: number) {
  summaries.delete(id);
}
export function summary(id: number) {
  const hit = summaries.get(id);
  if (hit && hit.until > Date.now()) return hit.data;
  const data = api<Listing>("products/" + id + "/reviews")
    .then((r) => ({ average: r.average, total: r.total, items: [] }))
    .catch((e) => {
      invalidateRating(id);
      throw e;
    });
  summaries.set(id, { until: Date.now() + 60000, data });
  return data;
}
export async function catalog(f: Filters, stale: () => boolean): Promise<Page> {
  const { rating, page, ...filters } = f;
  const params = new URLSearchParams({ page_size: rating ? "100" : "12" });
  for (const [key, value] of Object.entries(filters))
    if (value) params.set(key, value);
  if (!rating) return api<Page>("products?" + params + "&page=" + page);
  // The server filters by category, stock and price. Apply stars before pagination.
  const matches: Product[] = [];
  for (let n = 1; !stale(); n++) {
    const result = await api<Page>("products?" + params + "&page=" + n);
    for (let i = 0; i < result.items.length && !stale(); i += 4) {
      const chunk = result.items.slice(i, i + 4);
      const ratings = await Promise.all(chunk.map((p) => summary(p.id)));
      matches.push(
        ...chunk.filter((_, j) => (ratings[j].average ?? 0) >= Number(rating)),
      );
    }
    if (n * 100 >= result.total || !result.items.length) break;
  }
  return {
    items: matches.slice((page - 1) * 12, page * 12),
    total: matches.length,
  };
}

export function previousPrice(p: Product) {
  const key = "price-inr:" + p.id + ":" + p.slug;
  try {
    const old = Number(localStorage.getItem(key));
    if (Number.isSafeInteger(old) && old > p.price_cents) return old;
    if (old !== p.price_cents) localStorage.setItem(key, String(p.price_cents));
  } catch {
    /* Price comparisons are optional when storage is disabled. */
  }
  return null;
}
