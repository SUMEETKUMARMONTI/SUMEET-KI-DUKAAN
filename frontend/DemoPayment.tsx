import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ScanLine, CircleCheck } from "lucide-react";
import { api, money, type Order } from "./api";

export function DemoQR({ order }: { order: Order }) {
  const [proof, setProof] = useState("");
  const [error, fail] = useState(false);
  useEffect(() => {
    void api<{ proof: string }>("payments/orders/" + order.id + "/demo", "POST")
      .then((r) => setProof(r.proof))
      .catch(() => fail(true));
  }, [order.id]);
  if (error)
    return <p>Demo unavailable. Refresh the order to check its status.</p>;
  if (!proof) return <p>Preparing checkout…</p>;
  const link =
    location.origin +
    "/#demo-payment/" +
    (order.currency ?? "INR") +
    "/" +
    order.total_cents +
    "/" +
    order.id +
    "/" +
    proof;
  return (
    <section className="demo-pay" aria-label="QR payment demo">
      <div className="demo-label">
        <ScanLine size={18} /> Payment demo
      </div>
      <h3>Scan to try a payment</h3>
      <strong>{money(order.total_cents, order.currency)}</strong>
      <QRCodeSVG
        value={link}
        size={216}
        level="M"
        marginSize={4}
        title="Scan with your phone camera for a payment simulation"
      />
      <p>
        Use your phone camera. Only share this QR with your own device. It
        confirms a demo order without charging you.
      </p>
      <a
        className="primary"
        href={link}
        target="_blank"
        rel="noopener noreferrer"
      >
        Open demo on this device
      </a>
    </section>
  );
}

export function DemoScreen() {
  const [done, finish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const match =
    /^#demo-payment\/(INR|USD)\/(\d{1,10})\/(\d+)\/([a-f0-9]{64})$/.exec(
      location.hash,
    );
  return (
    <main className="demo-shell">
      <section className="demo-pay">
        <div className="demo-label">Payment demo</div>
        <h1>SUMEET KI DUKAAN</h1>
        {!match ? (
          <p>Invalid demo link. Scan the QR code again.</p>
        ) : (
          <>
            {done && <CircleCheck size={50} color="#216249" />}
            <strong>{money(Number(match[2]), match[1])}</strong>
            {done ? (
              <h2>Order confirmed</h2>
            ) : (
              <button
                className="primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  fail("");
                  try {
                    await api(
                      "payments/orders/" + match[3] + "/demo/confirm",
                      "POST",
                      { proof: match[4] },
                      false,
                    );
                    finish(true);
                  } catch {
                    fail(
                      "Could not confirm. Check the order status and scan a fresh QR if still pending.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Simulate payment
              </button>
            )}
            <p role="alert">{error}</p>
            <p>
              {done
                ? "Your demo confirmation email is queued. No money was charged and nothing will ship."
                : "This is a practice payment. No bank details or UPI PIN needed."}
            </p>
          </>
        )}
        <a href="/">Visit the store</a>
      </section>
    </main>
  );
}
