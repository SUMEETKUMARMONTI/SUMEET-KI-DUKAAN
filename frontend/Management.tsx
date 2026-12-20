import { Skeleton } from "./ui";
import { useEffect, useState } from "react";
import { api } from "./api";
type Category = { id: number; name: string; slug: string };
type Buyer = { id: number; email: string; blocked: boolean };
type Feedback = {
  id: number;
  product: string;
  rating: number;
  body: string;
  hidden: boolean;
};
type Row = Category | Buyer | Feedback;
export type ManagementTab = "Categories" | "Customers" | "Reviews";

export default function Management({ section }: { section: ManagementTab }) {
  const [rows, setRows] = useState<Row[]>([]),
    [page, setPage] = useState(1),
    [filter, setFilter] = useState(""),
    [editing, edit] = useState<Category>(),
    [version, reload] = useState(0),
    [error, fail] = useState(""),
    [notice, notify] = useState(""),
    [busy, setBusy] = useState(true);
  const categories = section === "Categories",
    customers = section === "Customers";
  const base = categories
    ? "categories"
    : customers
      ? "admin/users"
      : "admin/reviews";
  const url = categories
    ? base
    : base +
      "?page=" +
      page +
      (filter
        ? (customers ? "&q=" : "&hidden=") + encodeURIComponent(filter)
        : "");
  useEffect(() => {
    let active = true;
    setBusy(true);
    fail("");
    setRows([]);
    api<Row[]>(url)
      .then((data) => {
        if (active) setRows(data);
      })
      .catch((e) => {
        if (active) fail(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [url, version]);

  async function save(
    id: number | undefined,
    body: object | undefined,
    message: string,
  ) {
    if (busy) return;
    setBusy(true);
    fail("");
    notify("");
    try {
      await api(
        base + (id ? "/" + id : ""),
        id ? (body ? "PUT" : "DELETE") : "POST",
        body,
      );
      edit(undefined);
      notify(message);
      reload((v) => v + 1);
    } catch (e) {
      fail((e as Error).message);
      setBusy(false);
    }
  }
  function apply(value: string) {
    setPage(1);
    setFilter(value);
    notify("");
    reload((v) => v + 1);
  }
  return (
    <section className="management">
      <h3>{section}</h3>
      {categories ? (
        <form
          key={(editing?.id ?? 0) + "-" + version}
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            void save(
              editing?.id,
              Object.fromEntries(new FormData(e.currentTarget)),
              editing ? "Category updated" : "Category created",
            );
          }}
        >
          <div className="fields">
            <label>
              Category name
              <input
                name="name"
                required
                maxLength={100}
                defaultValue={editing?.name}
              />
            </label>
            <label>
              URL slug
              <input
                name="slug"
                required
                maxLength={120}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                placeholder="home-office"
                defaultValue={editing?.slug}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="primary" disabled={busy}>
              {editing ? "Update category" : "Create category"}
            </button>
            {editing && (
              <button type="button" onClick={() => edit(undefined)}>
                Discard
              </button>
            )}
          </div>
        </form>
      ) : customers ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            apply(String(new FormData(e.currentTarget).get("q")).trim());
          }}
        >
          <input
            name="q"
            aria-label="Customer email"
            placeholder="Search by email"
            maxLength={254}
          />
          <button className="pill" disabled={busy}>
            Find customer
          </button>
        </form>
      ) : (
        <select
          aria-label="Review visibility"
          disabled={busy}
          value={filter}
          onChange={(e) => apply(e.target.value)}
        >
          <option value="">All reviews</option>
          <option value="false">Published</option>
          <option value="true">Hidden</option>
        </select>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {busy ? (
        <Skeleton />
      ) : !rows.length && !error ? (
        <p>No matching {section.toLowerCase()}.</p>
      ) : null}
      {rows.map((row) => (
        <div key={row.id} className="manage-row">
          {"slug" in row ? (
            <>
              <div>
                <strong>{row.name}</strong>
                <p>{row.slug}</p>
              </div>
              <div className="flex gap-2">
                <button
                  className="pill"
                  disabled={busy}
                  onClick={() => {
                    edit(row);
                    fail("");
                    notify("");
                    window.scrollTo(0, 0);
                  }}
                >
                  Edit
                </button>
                <button
                  className="pill"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        "Delete " +
                          row.name +
                          "? Only empty categories can be deleted.",
                      )
                    )
                      void save(row.id, undefined, "Category deleted");
                  }}
                >
                  Delete
                </button>
              </div>
            </>
          ) : "email" in row ? (
            <>
              <div>
                <strong>{row.email}</strong>
                <p>{row.blocked ? "Blocked" : "Active"}</p>
              </div>
              <button
                disabled={busy}
                className="pill"
                onClick={() => {
                  if (
                    confirm(
                      row.blocked
                        ? "Restore access for " + row.email + "?"
                        : "Block " +
                            row.email +
                            " and sign them out on all devices?",
                    )
                  )
                    void save(
                      row.id,
                      { blocked: !row.blocked },
                      row.blocked ? "Access restored" : "Customer blocked",
                    );
                }}
              >
                {row.blocked ? "Unblock" : "Block"}
              </button>
            </>
          ) : (
            <>
              <div>
                <strong>
                  {row.product} · {row.rating}/5
                </strong>
                <p className="whitespace-pre-wrap">{row.body}</p>
                <small>{row.hidden ? "Hidden" : "Published"}</small>
              </div>
              <button
                disabled={busy}
                className="pill"
                onClick={() =>
                  void save(
                    row.id,
                    { hidden: !row.hidden },
                    row.hidden ? "Review restored" : "Review hidden",
                  )
                }
              >
                {row.hidden ? "Restore" : "Hide"}
              </button>
            </>
          )}
        </div>
      ))}
      {!categories && (
        <div className="pager">
          <button
            disabled={busy || page === 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          {page}
          <button
            disabled={busy || rows.length < 20}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
