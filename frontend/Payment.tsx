import { useState, useEffect } from "react";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { DemoQR } from "./DemoPayment";
import { loadStripe } from "@stripe/stripe-js";
import { api, money, type Order } from "./api";
const key = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
const stripe = key?.startsWith("pk_test_") ? loadStripe(key) : null;

export const stripeEnabled = !!stripe;
function Card({ order, done }: { order: Order; done: () => void }) {
  const sdk = useStripe(),
    elements = useElements();
  const [busy, set] = useState(false),
    [error, fail] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!sdk || !elements || busy) return;
        set(true);
        try {
          const result = await sdk.confirmPayment({
            elements,
            redirect: "if_required",
          });
          if (result.error) fail(result.error.message || "Try another card.");
          else done();
        } catch {
          fail("Connection interrupted. Check order status before retrying.");
        } finally {
          set(false);
        }
      }}
    >
      <PaymentElement />
      <p role="alert">{error}</p>
      <button className="primary" disabled={!sdk || busy}>
        Pay {money(order.total_cents, order.currency)} · Test mode
      </button>
    </form>
  );
}
export default function Payment(props: { order: Order; done: () => void }) {
  return (
    <>
      {!stripe && <DemoQR order={props.order} />}
      {stripe && <StripePayment {...props} />}
    </>
  );
}
function StripePayment({ order, done }: { order: Order; done: () => void }) {
  const [secret, set] = useState(""),
    [error, fail] = useState("");
  useEffect(() => {
    if (stripe)
      api<{ client_secret: string }>(
        "payments/orders/" + order.id + "/intent",
        "POST",
      )
        .then((d) => set(d.client_secret))
        .catch((e) => fail(e.message));
  }, [order.id]);
  if (!secret) return <p>{error || "Preparing secure payment…"}</p>;
  return (
    <Elements stripe={stripe} options={{ clientSecret: secret }}>
      <Card order={order} done={done} />
    </Elements>
  );
}
