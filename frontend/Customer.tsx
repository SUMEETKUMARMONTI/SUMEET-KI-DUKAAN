import { useState, type FormEvent } from "react";
import { api, validNewPassword } from "./api";

export type Panel = {
  display_name: string;
  addresses: { id: number; shipping_address: string }[];
  reviews: {
    product_id: number;
    product_name: string;
    rating: number;
    body: string;
  }[];
};

export default function Customer({
  panel,
  update,
  signedOut,
  show,
}: {
  panel: Panel;
  update: (data: Panel) => void;
  signedOut: () => void;
  show: (id: number) => void;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [editing, edit] = useState<number>();
  const address = panel.addresses.find((a) => a.id === editing);
  async function save(
    path: string,
    method: string,
    body?: Record<string, string>,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (path === "password" && body) {
        if (body.new_password !== body.confirmation)
          throw Error("Passwords do not match.");
        if (!validNewPassword(body.new_password))
          throw Error("Use at least 12 characters and at most 72 UTF-8 bytes.");
        delete body.confirmation;
      }
      await api("customer/" + path, method, body);
      if (path === "password") {
        signedOut();
        return;
      }
      update(await api<Panel>("customer"));
      edit(undefined);
      setMessage(
        method === "DELETE"
          ? "Address removed"
          : path === "profile"
            ? "Profile saved"
            : "Address saved",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(path: string, method = "PUT") {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void save(
        path,
        method,
        Object.fromEntries(new FormData(event.currentTarget)) as Record<
          string,
          string
        >,
      );
    };
  }
  return (
    <div className="stack customer">
      <details open>
        <summary>Profile</summary>
        <form className="stack" onSubmit={submit("profile")}>
          <label>
            Display name
            <input
              required
              maxLength={80}
              name="display_name"
              defaultValue={panel.display_name}
            />
          </label>
          <button disabled={busy}>Save profile</button>
        </form>
      </details>
      <details>
        <summary>Saved addresses ({panel.addresses.length})</summary>
        {panel.addresses.map((a) => (
          <div key={a.id} className="stack">
            <p className="whitespace-pre-wrap">{a.shipping_address}</p>
            <div className="flex gap-2">
              <button onClick={() => edit(a.id)}>Edit</button>
              <button
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Remove this address?"))
                    void save("addresses/" + a.id, "DELETE");
                }}
              >
                Remove
              </button>
            </div>
          </div>
        ))}
        <form
          key={String(editing) + "-" + panel.addresses.length}
          className="stack"
          onSubmit={submit(
            address ? "addresses/" + address.id : "addresses",
            address ? "PUT" : "POST",
          )}
        >
          <label>
            Shipping address · use fictional details only
            <textarea
              required
              minLength={5}
              maxLength={1000}
              name="shipping_address"
              defaultValue={address?.shipping_address}
            />
          </label>
          <button disabled={busy}>
            {address ? "Update address" : "Add address"}
          </button>
          {address && (
            <button type="button" onClick={() => edit(undefined)}>
              Cancel edit
            </button>
          )}
        </form>
      </details>
      <details>
        <summary>My reviews ({panel.reviews.length})</summary>
        {!panel.reviews.length && (
          <p>Open a delivered order to review your purchase.</p>
        )}
        {panel.reviews.map((r) => (
          <div className="stack" key={r.product_id}>
            <button onClick={() => show(r.product_id)}>{r.product_name}</button>
            <strong>{r.rating} / 5</strong>
            <p>{r.body}</p>
          </div>
        ))}
      </details>
      <details>
        <summary>Change password</summary>
        <form className="stack" onSubmit={submit("password")}>
          <label>
            Current password
            <input
              name="current_password"
              required
              type="password"
              autoComplete="current-password"
            />
          </label>
          <label>
            New password
            <input
              name="new_password"
              required
              type="password"
              autoComplete="new-password"
              minLength={12}
            />
          </label>
          <label>
            Confirm new password
            <input
              name="confirmation"
              required
              type="password"
              autoComplete="new-password"
            />
          </label>
          <p>
            Use at least 12 characters and at most 72 UTF-8 bytes. Changing your
            password signs you out on every device.
          </p>
          <button disabled={busy}>Update password</button>
        </form>
      </details>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
