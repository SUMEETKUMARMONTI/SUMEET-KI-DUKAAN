import { useState, useEffect, type FormEvent } from "react";
import { api } from "./api";
import { invalidateRating, type Listing } from "./catalog";
import { StarRating } from "./ui";
function Breakdown({
  data,
  path,
  page,
}: {
  data: Listing;
  path: string;
  page: number;
}) {
  const [counts, set] = useState<number[]>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let live = true;
    async function count() {
      const ratings = new Map<number, number>();
      for (let n = 1; live && n <= Math.ceil(data.total / 5); n++) {
        const batch =
          n === page ? data : await api<Listing>(path + "?page=" + n);
        for (const item of batch.items) ratings.set(item.id, item.rating);
      }
      if (!live) return;
      if (ratings.size !== data.total) throw Error("Reviews changed");
      const buckets = [0, 0, 0, 0, 0, 0];
      for (const score of ratings.values()) buckets[score]++;
      set(buckets);
    }
    void count().catch(() => {
      if (live) fail(true);
    });
    return () => {
      live = false;
    };
  }, [path, data.total]);
  if (failed) return <small>Rating breakdown unavailable.</small>;
  if (!counts) return <small>Counting ratings…</small>;
  return (
    <div className="breakdown">
      {[5, 4, 3, 2, 1].map((n) => {
        const count = counts[n];
        return (
          <div key={n}>
            <span>{n} stars</span>
            <progress
              aria-label={n + " stars"}
              max={data.total}
              value={count}
            />
            <span>{count}</span>
          </div>
        );
      })}
    </div>
  );
}
export default function Reviews({
  id,
  logged,
  admin,
  reviewed,
  onReview,
}: {
  id: number;
  logged: boolean;
  admin: boolean;
  reviewed: boolean;
  onReview: (feedback: { rating: number; body: string }) => void;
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
      const feedback = await api<{ rating: number; body: string }>(
        path,
        "POST",
        {
          rating: Number(form.get("rating")),
          body: form.get("body"),
        },
      );
      setPage(1);
      invalidateRating(id);
      onReview({ rating: feedback.rating, body: feedback.body });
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
          {data.total > 0 && (
            <Breakdown key={data.total} data={data} path={path} page={page} />
          )}
          {data.items.map((i) => (
            <div key={i.id}>
              <StarRating value={i.rating} /> Verified buyer ·{" "}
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
      ) : admin ? null : reviewed ? (
        <p>You already reviewed this item.</p>
      ) : logged ? (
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
