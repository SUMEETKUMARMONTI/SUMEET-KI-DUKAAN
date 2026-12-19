import { useState, useEffect, type FormEvent } from "react";
import { api } from "./api";
type Listing = {
  average: number | null;
  total: number;
  items: { id: number; body: string; rating: number; created_at: string }[];
};
export default function Reviews({
  id,
  logged,
  admin,
}: {
  id: number;
  logged: boolean;
  admin: boolean;
}) {
  const path = "products/" + id + "/reviews";
  const [page, setPage] = useState(1),
    [data, setData] = useState<Listing>(),
    [error, fail] = useState(""),
    [posted, setPosted] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    fail("");
    api<Listing>(path + "?page=" + page)
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, page, posted]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const form = new FormData(e.currentTarget);
    try {
      await api(path, "POST", {
        rating: Number(form.get("rating")),
        body: form.get("body"),
      });
      setPage(1);
      setPosted(true);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="reviews stack">
      <h2>Customer reviews</h2>
      {data && (
        <>
          <strong>
            {data.total
              ? "★ " +
                data.average?.toFixed(1) +
                " / 5 · " +
                data.total +
                (data.total === 1 ? " review" : " reviews")
              : "No reviews yet"}
          </strong>
          {data.items.map((i) => (
            <div key={i.id}>
              <b>{"★".repeat(i.rating)}</b> · Verified buyer ·{" "}
              {new Date(i.created_at).toLocaleDateString()}
              <p className="whitespace-pre-wrap">{i.body}</p>
            </div>
          ))}
          {data.total > 5 && (
            <div className="row">
              <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              {page}
              <button
                disabled={page * 5 >= data.total}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {posted ? (
        <p role="status">Review published.</p>
      ) : admin ? null : logged ? (
        <form className="stack" onSubmit={submit}>
          <p>Received this item? You can review it once after delivery.</p>
          <label>
            Rating{" "}
            <select required defaultValue="" name="rating">
              <option value="" disabled>
                Choose stars
              </option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} / 5
                </option>
              ))}
            </select>
          </label>
          <label>
            Your review
            <textarea required name="body" maxLength={2000} />
          </label>
          <button disabled={busy} className="primary">
            Publish review
          </button>
        </form>
      ) : (
        <p>Sign in after delivery to leave a review.</p>
      )}
    </section>
  );
}
