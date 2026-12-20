import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Check,
  CircleCheck,
  CreditCard,
  MapPin,
  Minus,
  Plus,
  QrCode,
  Trash2,
  Ticket,
} from "lucide-react";
import { money, type Cart, type Line, type Order } from "./api";
import { Button, EmptyState, Input } from "./ui";
import type { Panel } from "./Customer";
const stripeEnabled = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY?.startsWith(
  "pk_test_",
);

type Edit = {
  busy: boolean;
  change: (line: Line, qty: number, done?: () => void) => void;
};
function Items({ cart, edit }: { cart: Cart; edit?: Edit }) {
  return (
    <ul className="bag-lines">
      {cart.items.map((line) => (
        <li key={line.product_id}>
          <div>
            <strong>{line.product_name}</strong>
            <small>
              {line.quantity} × {money(line.unit_price_cents, cart.currency)}
            </small>
            {line.available === false && (
              <p role="alert">
                Unavailable. Reduce the quantity or remove this item.
              </p>
            )}
          </div>
          <b>{money(line.quantity * line.unit_price_cents, cart.currency)}</b>
          {edit && (
            <div className="bag-actions">
              <div className="stepper">
                <button
                  aria-label="Decrease"
                  disabled={edit.busy || line.quantity <= 1}
                  onClick={() => edit.change(line, line.quantity - 1)}
                >
                  <Minus size={16} />
                </button>
                <span>{line.quantity}</span>
                <button
                  aria-label="Increase"
                  disabled={edit.busy || line.quantity >= 999}
                  onClick={() => edit.change(line, line.quantity + 1)}
                >
                  <Plus size={16} />
                </button>
              </div>
              <button
                aria-label="Remove"
                disabled={edit.busy}
                onClick={() => edit.change(line, 0)}
              >
                <Trash2 size={16} />
                Remove
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
function Coupon() {
  const [message, set] = useState("");
  return (
    <form
      className="coupon"
      onSubmit={(e) => {
        e.preventDefault();
        set("No coupons are active in this demo. Your total is unchanged.");
      }}
    >
      <div>
        <Ticket size={18} />
        <Input
          label="Coupon code"
          required
          maxLength={40}
          onChange={() => set("")}
          placeholder="Enter code"
        />
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </div>
      <small role="status">{message}</small>
    </form>
  );
}
function Summary({
  cart,
  coupon,
  children,
}: {
  cart: Cart;
  coupon?: boolean;
  children?: ReactNode;
}) {
  const amount = money(cart.total_cents, cart.currency);
  return (
    <aside className="order-summary" aria-label="Order summary">
      <h3>Order summary</h3>
      {coupon && <Coupon />}
      {!coupon && <Items cart={cart} />}
      <div className="row">
        <span>Subtotal</span>
        {amount}
      </div>
      <div className="row">
        <span>Delivery</span>
        {money(0, cart.currency)}
      </div>
      <div className="row">
        <span>Discount</span>
        {money(0, cart.currency)}
      </div>
      <div className="row grand">
        <strong>Total</strong>
        <strong>{amount}</strong>
      </div>
      {children}
    </aside>
  );
}
export function Bag({
  cart,
  busy,
  change,
  restore,
  next,
  shop,
}: Edit & {
  cart: Cart;
  restore: (line: Line, done: () => void) => void;
  next: () => void;
  shop: () => void;
}) {
  const [removed, set] = useState<Line>();
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => set(undefined), 9000);
    return () => clearTimeout(timer);
  }, [removed]);
  return (
    <>
      <h2>Shopping bag</h2>
      {removed && (
        <div className="toast undo" role="status">
          {removed.product_name} removed
          <button
            disabled={busy}
            onClick={() => restore(removed, () => set(undefined))}
          >
            Undo
          </button>
        </div>
      )}
      {cart.items.length ? (
        <div className="checkout-layout">
          <Items
            cart={cart}
            edit={{
              busy,
              change: (line, qty) =>
                change(line, qty, () => {
                  if (!qty) set(line);
                }),
            }}
          />
          <Summary coupon cart={cart}>
            <Button
              disabled={busy || cart.items.some((i) => !i.available)}
              onClick={next}
            >
              Checkout
              <ArrowRight size={18} />
            </Button>
          </Summary>
        </div>
      ) : (
        <EmptyState title="Your bag is empty.">
          <Button onClick={shop}>Continue shopping</Button>
        </EmptyState>
      )}
    </>
  );
}
const method = stripeEnabled ? "Stripe test card" : "Demo QR payment";
export function Checkout({
  cart,
  addresses,
  busy,
  reserve,
}: {
  cart: Cart;
  addresses: Panel["addresses"];
  busy: boolean;
  reserve: (address: string) => void;
}) {
  const [step, set] = useState(0),
    [address, write] = useState(""),
    [error, fail] = useState(false);
  return (
    <>
      <h2>Checkout</h2>
      <div className="checkout-layout">
        <div className="checkout-panel">
          <ol className="steps" aria-label="Checkout progress">
            {["Address", "Payment", "Review"].map((name, i) => (
              <li key={name} aria-current={step === i ? "step" : undefined}>
                <button disabled={i >= step || busy} onClick={() => set(i)}>
                  <span>{i < step ? <Check size={15} /> : i + 1}</span>
                  {name}
                </button>
              </li>
            ))}
          </ol>
          {step === 0 ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (address.trim().length < 5) {
                  fail(true);
                  return;
                }
                set(1);
              }}
            >
              <h3>Delivery address</h3>
              {!!addresses.length && (
                <div
                  className="addresses"
                  role="group"
                  aria-label="Saved addresses"
                >
                  {addresses.map((a) => (
                    <button
                      type="button"
                      aria-pressed={a.shipping_address === address}
                      key={a.id}
                      onClick={() => {
                        write(a.shipping_address);
                        fail(false);
                      }}
                    >
                      <MapPin size={18} />
                      {a.shipping_address}
                    </button>
                  ))}
                </div>
              )}
              <label>
                Shipping address · use fictional details only
                <textarea
                  name="shipping_address"
                  rows={4}
                  required
                  maxLength={1000}
                  aria-invalid={error}
                  value={address}
                  onChange={(e) => {
                    write(e.target.value);
                    fail(false);
                  }}
                />
              </label>
              {error && <p role="alert">Enter at least five characters.</p>}
              <Button type="submit">Continue to payment</Button>
            </form>
          ) : step === 1 ? (
            <div className="stack">
              <h3>Payment method</h3>
              <div className="payment-choice">
                {stripeEnabled ? <CreditCard /> : <QrCode />}
                {method}
                <CircleCheck size={20} />
              </div>
              <p>
                Review your order first. You’ll complete the test payment after
                reserving. No real charge or shipment.
              </p>
              <Button onClick={() => set(2)}>Review order</Button>
            </div>
          ) : (
            <div className="stack">
              <h3>Review your order</h3>
              <strong>Shipping address</strong>
              <p>{address}</p>
              <strong>Payment</strong>
              <p>{method}</p>
              <p>
                Prices are checked again when you reserve. Reservations expire
                in 30 minutes.
              </p>
              <Button loading={busy} onClick={() => reserve(address.trim())}>
                Reserve and continue
              </Button>
            </div>
          )}
        </div>
        <Summary cart={cart} />
      </div>
    </>
  );
}
export function Timeline({ status }: { status: string }) {
  const terminal = ["cancelled", "refunded", "confirmed"].includes(status);
  const steps = terminal
    ? [
        "Placed",
        status === "confirmed"
          ? "Demo confirmed"
          : status === "cancelled"
            ? "Cancelled"
            : "Refunded",
      ]
    : ["Placed", "Paid", "Shipped", "Delivered"];
  const index = terminal
    ? 1
    : ["pending", "paid", "shipped", "delivered"].indexOf(status);
  return (
    <ol className="timeline" aria-label="Order progress">
      {steps.map((name, i) => (
        <li
          key={name}
          aria-current={i === index ? "step" : undefined}
          className={i <= index ? "reached" : ""}
        >
          <span>{i <= index && <Check size={13} />}</span>
          {name}
        </li>
      ))}
    </ol>
  );
}
export function Receipt({
  order,
  children,
}: {
  order: Order;
  children: ReactNode;
}) {
  const demo = order.status === "confirmed",
    success = demo || order.status === "paid";
  return (
    <div className="checkout-layout">
      <div className="checkout-panel stack">
        {success && (
          <div className="success-mark">
            <CircleCheck />
            <h2>{demo ? "Demo order confirmed" : "Payment successful"}</h2>
          </div>
        )}
        <div className="row">
          <strong>Order #{order.id}</strong>
          <b className="capitalize">{order.status}</b>
        </div>
        <Timeline status={order.status} />
        {demo && <p>No money was charged and nothing will ship.</p>}
        <strong>Shipping address</strong>
        <p>{order.shipping_address}</p>
        {children}
      </div>
      <Summary cart={order} />
    </div>
  );
}
