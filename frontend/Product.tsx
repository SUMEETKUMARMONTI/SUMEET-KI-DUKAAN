import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Heart,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  ZoomIn,
} from "lucide-react";
import { api, money, type Product } from "./api";
import { previousPrice, summary, type Listing } from "./catalog";
import { Button, Modal, Tabs } from "./ui";
import Reviews from "./Reviews";
import Photo from "./Photo";

function Rating({ id }: { id: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [data, set] = useState<Listing>();
  useEffect(() => {
    let live = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void summary(id)
        .then((r) => {
          if (live) set(r);
        })
        .catch(() => {});
    });
    observer.observe(ref.current!);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [id]);
  return (
    <span className="score" ref={ref}>
      {data?.total ? (
        <>
          <Star size={14} fill="currentColor" />
          {data.average?.toFixed(1)} ({data.total})
        </>
      ) : data ? (
        "No reviews yet"
      ) : null}
    </span>
  );
}
function Price({ p }: { p: Product }) {
  const [old, set] = useState<number | null>(null);
  useEffect(() => set(previousPrice(p)), [p]);
  const drop = old ? Math.floor((100 * (old - p.price_cents)) / old) : 0;
  return (
    <span className="cost">
      <b>{money(p.price_cents)}</b>
      {old && (
        <>
          <del title="Previously seen on this device">{money(old)}</del>
          <small>
            {drop ? drop + "% lower" : "Price drop"} since last high
          </small>
        </>
      )}
    </span>
  );
}
type Actions = {
  p: Product;
  busy: boolean;
  admin: boolean;
  saved: boolean;
  save: () => void;
  add: (p: Product, n: number, buy?: boolean) => void;
};
function Save({ p, saved, save }: Pick<Actions, "p" | "saved" | "save">) {
  return (
    <button
      className="heart"
      aria-label={"Save " + p.name}
      aria-pressed={saved}
      onClick={save}
    >
      <Heart size={18} />
    </button>
  );
}
export function ProductCard(props: Actions & { show: () => void }) {
  const { p, show, busy, admin, add } = props;
  return (
    <article className="product-tile">
      <button className="picture" aria-label={"View " + p.name} onClick={show}>
        <Photo p={p} />
        {p.images.length > 1 && (
          <span className="swap">
            <Photo p={p} index={1} />
          </span>
        )}
      </button>
      <Save {...props} />
      <div className="tile-info">
        <div className="tile-meta">
          <small>{p.category.name}</small>
          <Rating id={p.id} />
        </div>
        <button className="tile-name" onClick={show}>
          {p.name}
        </button>
        <p className="excerpt">{p.description}</p>
        <div className="row">
          <Price p={p} />
          {p.stock ? (
            !admin && (
              <button
                className="circle"
                disabled={busy}
                aria-label={"Add " + p.name}
                onClick={() => add(p, 1)}
              >
                <Plus size={19} />
              </button>
            )
          ) : (
            <small>Sold out</small>
          )}
        </div>
      </div>
    </article>
  );
}
function Gallery({ p }: { p: Product }) {
  const [index, set] = useState(0),
    [zoom, toggle] = useState(false);
  return (
    <div className="gallery">
      <button
        className="picture"
        aria-label="Zoom product image"
        onClick={() => toggle(true)}
      >
        <Photo key={index} p={p} index={index} />
        <ZoomIn className="zoom-icon" />
      </button>
      {p.images.length > 1 && (
        <div className="thumbnails">
          {p.images.map((_, i) => (
            <button
              className="picture"
              aria-label={"Image " + (i + 1)}
              key={i}
              aria-pressed={index === i}
              onClick={() => set(i)}
            >
              <Photo p={p} index={i} />
            </button>
          ))}
        </div>
      )}
      {zoom && (
        <Modal title={p.name} close={() => toggle(false)}>
          <div className="picture full-photo">
            <Photo p={p} index={index} />
          </div>
        </Modal>
      )}
    </div>
  );
}
function Related({
  p,
  cards,
}: {
  p: Product;
  cards: (items: Product[]) => ReactNode;
}) {
  const [items, set] = useState<Product[]>([]);
  useEffect(() => {
    let live = true;
    void api<{ items: Product[] }>(
      "products?category=" +
        encodeURIComponent(p.category.slug) +
        "&page_size=5&sort=featured",
    )
      .then((r) => {
        if (live) set(r.items.filter((item) => item.id !== p.id).slice(0, 4));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [p]);
  return items.length ? (
    <section className="related">
      <h2>More in {p.category.name}</h2>
      {cards(items)}
    </section>
  ) : null;
}
export function ProductDetail(
  props: Actions & {
    logged: boolean;
    reviewed: boolean;
    onReview: (feedback: { rating: number; body: string }) => void;
    quantity: number;
    change: (n: number) => void;
    bag: () => void;
    cards: (items: Product[]) => ReactNode;
    hasCart: boolean;
  },
) {
  const {
    p,
    quantity: q,
    change,
    logged,
    busy,
    admin,
    add,
    bag,
    cards,
    hasCart,
  } = props;
  const limit = Math.min(999, p.stock);
  const disabled = busy || q < 1 || q > limit || !Number.isInteger(q);
  return (
    <div className="product-page">
      <div className="detail">
        <Gallery p={p} />
        <div className="offer">
          <div className="row">
            <small>{p.category.name}</small>
            <Save {...props} />
          </div>
          <h2>{p.name}</h2>
          <Rating key={String(props.reviewed)} id={p.id} />
          <Price p={p} />
          <strong className="stock">
            {!p.stock
              ? "Sold out"
              : p.stock <= 5
                ? "Only " + p.stock + " left"
                : "In stock"}
          </strong>
          {!admin && !!p.stock && (
            <>
              <div className="stepper">
                <button
                  aria-label="Decrease quantity"
                  disabled={q <= 1}
                  onClick={() => change(q - 1)}
                >
                  <Minus size={16} />
                </button>
                <input
                  aria-label="Quantity"
                  type="number"
                  min={1}
                  max={limit}
                  value={q || ""}
                  onChange={(e) => change(Number(e.target.value))}
                />
                <button
                  aria-label="Increase quantity"
                  disabled={q >= limit}
                  onClick={() => change(q + 1)}
                >
                  <Plus size={16} />
                </button>
              </div>
              {(q < 1 || q > limit || !Number.isInteger(q)) && (
                <small role="alert">
                  Choose a whole number from 1 to {limit}.
                </small>
              )}
              <div className="purchase">
                <Button
                  variant="secondary"
                  disabled={disabled}
                  onClick={() => add(p, q)}
                >
                  <ShoppingBag size={17} />
                  {logged ? "Add to bag" : "Sign in to shop"}
                </Button>
                <Button disabled={disabled} onClick={() => add(p, q, true)}>
                  Buy now
                  <ArrowRight size={16} />
                </Button>
              </div>
              {logged && hasCart && (
                <small>Buy now includes the items already in your bag.</small>
              )}
            </>
          )}
          {!admin && (
            <button className="more" onClick={bag}>
              View bag
            </button>
          )}
        </div>
      </div>
      <Tabs
        key={p.id}
        label="Product information"
        items={{
          Description: <p className="whitespace-pre-wrap">{p.description}</p>,
          Specifications: (
            <dl>
              {[
                ["Category", p.category.name],
                ["Product code", p.slug],
                ["Available units", String(p.stock)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ),
          Reviews: (
            <Reviews
              id={p.id}
              logged={logged}
              admin={admin}
              reviewed={props.reviewed}
              onReview={props.onReview}
            />
          ),
        }}
      />
      <Related p={p} cards={cards} />
    </div>
  );
}
