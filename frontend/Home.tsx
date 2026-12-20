import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Truck,
  ShieldCheck,
  Headphones,
  RotateCcw,
  Clock3,
  Store,
} from "lucide-react";
import { api, money, type Product } from "./api";
import { Button, Card, EmptyState, Skeleton, StarRating } from "./ui";
import { Sprite } from "./Photo";

const covers: Record<string, string> = {
  audio: "harbor-wireless-headphones",
  office: "slate-mechanical-keyboard",
  fitness: "iron-kettlebell-8kg",
  kitchen: "gooseneck-kettle",
  outdoors: "summit-daypack",
};
const slides = [
  {
    category: "audio",
    title: ["Find your", "sound."],
    label: "The audio edit",
    cta: "Shop audio",
  },
  {
    category: "office",
    title: ["Room to", "focus."],
    label: "Desk essentials",
    cta: "Shop office",
  },
  {
    category: "outdoors",
    title: ["Pack for", "adventure."],
    label: "The outdoor edit",
    cta: "Shop outdoors",
  },
];
type Shop = (category?: string, sort?: string) => void;
function Carousel({ shop }: { shop: Shop }) {
  const [index, set] = useState(0);
  const slide = slides[index];
  return (
    <section
      aria-label="Collections"
      aria-roledescription="carousel"
      className={"hero collection " + slide.category}
    >
      {index === 0 ? (
        <div className="art" />
      ) : (
        <div className="feature-art">
          <Sprite slug={covers[slide.category]} name={slide.label} />
        </div>
      )}
      <div className="copy" aria-live="polite">
        <small>{slide.label}</small>
        <h1>
          {slide.title[0]}
          <br />
          {slide.title[1]}
        </h1>
        <button className="primary" onClick={() => shop(slide.category)}>
          {slide.cta}
          <ArrowRight size={18} />
        </button>
      </div>
      <div className="slide-controls">
        <button
          aria-label="Previous collection"
          onClick={() => set((index + slides.length - 1) % slides.length)}
        >
          <ArrowLeft />
        </button>
        <span>
          0{index + 1} / 0{slides.length}
        </span>
        <button
          aria-label="Next collection"
          onClick={() => set((index + 1) % slides.length)}
        >
          <ArrowRight />
        </button>
      </div>
    </section>
  );
}

const benefits = [
  [Truck, "Free delivery", "Above ₹499"],
  [ShieldCheck, "Secure payment", "Test checkout"],
  [RotateCcw, "Easy returns", "Demo policy"],
  [Headphones, "24/7 support", "Demo service"],
] as const;
const quotes = [
  [
    "The speaker fits on my kitchen shelf. I can finally hear my podcasts over the mixer.",
    "Ananya",
    "Pune",
  ],
  [
    "I bought the desk lamp for late-night reading. The warm light is just right.",
    "Rohan",
    "Mumbai",
  ],
  [
    "My steel bottle goes from the gym to the office every morning. It fits my bag perfectly.",
    "Meera",
    "Bengaluru",
  ],
];

function DailyPick({
  products,
  show,
}: {
  products: Product[];
  show: (id: number) => void;
}) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.floor(now / 1000) + 19800; // Indian Standard Time
  const remaining = 86400 - (seconds % 86400);
  const time = [
    Math.floor(remaining / 3600),
    Math.floor(remaining / 60) % 60,
    remaining % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  const choices = products
    .filter((p) => p.stock > 0)
    .sort((a, b) => a.price_cents - b.price_cents)
    .slice(0, 6);
  if (choices.length < 2) return null;
  const pick = choices[Math.floor(seconds / 86400) % choices.length];
  return (
    <section className="daily">
      <div>
        <small>Daily deals · Value pick</small>
        <h2>{pick.name}</h2>
        <strong>{money(pick.price_cents)}</strong>
      </div>
      <div>
        <p>Next pick at midnight IST</p>
        <span role="timer">
          <Clock3 />
          {time}
        </span>
      </div>
      <Button variant="secondary" onClick={() => show(pick.id)}>
        View product
        <ArrowUpRight size={18} />
      </Button>
    </section>
  );
}
type Props = {
  shop: Shop;
  show: (id: number) => void;
  categories: { name: string; slug: string }[];
  products: Product[];
  cards: (items: Product[]) => ReactNode;
  loading: boolean;
  failure: string;
  retry: () => void;
  children: ReactNode;
};
export default function Home({
  shop,
  show,
  categories,
  products,
  cards,
  loading,
  failure,
  retry,
  children,
}: Props) {
  const [latest, set] = useState<Product[]>([]);
  useEffect(() => {
    let live = true;
    void api<{ items: Product[] }>("products?sort=newest&page_size=16")
      .then((r) => {
        if (live) set(r.items);
      })
      .catch(() => {
        if (live) set([]);
      });
    return () => {
      live = false;
    };
  }, []);
  const spotlight = products.slice(0, 4);
  const trending = products.slice(4, 8);
  const seen = new Set([...spotlight, ...trending].map((p) => p.id));
  const arrivals = latest.filter((p) => !seen.has(p.id)).slice(0, 4);
  function row(title: string, items: Product[], sort = "featured", note = "") {
    return (
      items.length > 0 && (
        <section className="home-block">
          <div className="row">
            <h2>{title}</h2>
            <button className="more" onClick={() => shop("", sort)}>
              View all
              <ArrowRight size={17} />
            </button>
          </div>
          {note && <p className="subline">{note}</p>}
          {cards(items)}
        </section>
      )
    );
  }
  return (
    <div className="landing">
      <Carousel shop={shop} />
      <section className="home-block">
        <div className="row">
          <h2>Shop by category</h2>
          <button className="more" onClick={() => shop()}>
            Shop all
            <ArrowRight size={17} />
          </button>
        </div>
        <div className="departments">
          {categories.map((c) => (
            <button key={c.slug} onClick={() => shop(c.slug)}>
              <span>
                {covers[c.slug] ? (
                  <Sprite slug={covers[c.slug]} name="" />
                ) : (
                  <Store />
                )}
              </span>
              {c.name}
              <ArrowUpRight size={16} />
            </button>
          ))}
          {categories.length % 2 === 1 && (
            <button className="browse-tile" onClick={() => shop()}>
              <span>
                <Store />
              </span>
              All items
            </button>
          )}
        </div>
      </section>
      {loading ? (
        <Skeleton />
      ) : failure || !products.length ? (
        <EmptyState
          title={
            failure ? "We couldn’t load the store" : "No products available."
          }
        >
          {failure && <p>{failure}</p>}
          <Button onClick={retry}>Retry</Button>
        </EmptyState>
      ) : (
        <>
          {row("Featured", spotlight)}
          <DailyPick products={products} show={show} />
          {row("Trending", trending, "featured", "Curated by Sumeet Ki Dukaan")}
          {row("New arrivals", arrivals, "newest")}
        </>
      )}
      <section aria-label="Demo store services" className="assurances">
        {benefits.map(([Icon, title, detail]) => (
          <div key={title}>
            <Icon />
            <div>
              <strong>{title}</strong>
              <span>{detail}</span>
            </div>
          </div>
        ))}
      </section>
      <section className="home-block">
        <h2>Customer stories</h2>
        <p className="subline">Sample testimonials for this demo store</p>
        <div className="quotes">
          {quotes.map(([quote, name, city]) => (
            <Card key={name}>
              <StarRating value={5} />
              <blockquote>“{quote}”</blockquote>
              <strong>
                {name} · {city}
              </strong>
            </Card>
          ))}
        </div>
      </section>
      {children}
    </div>
  );
}
