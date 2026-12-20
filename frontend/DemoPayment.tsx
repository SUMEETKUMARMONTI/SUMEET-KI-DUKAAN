import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ScanLine, CircleCheck } from "lucide-react";
import { money, type Order } from "./api";

export function DemoQR({ order }: { order: Order }) {
  const link =
    location.origin +
    "/#demo-payment/" +
    (order.currency ?? "INR") +
    "/" +
    order.total_cents;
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
      <p>Use your phone camera. No money moves and your order stays pending.</p>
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
  const match = /^#demo-payment\/(INR|USD)\/(\d{1,10})$/.exec(location.hash);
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
              <h2>Simulation complete</h2>
            ) : (
              <button className="primary" onClick={() => finish(true)}>
                Simulate payment
              </button>
            )}
            <p>
              {done
                ? "No money was transferred. Your order is still pending. You can close this tab."
                : "This is a practice payment. No bank details or UPI PIN needed."}
            </p>
          </>
        )}
        <a href="/">Visit the store</a>
      </section>
    </main>
  );
}
