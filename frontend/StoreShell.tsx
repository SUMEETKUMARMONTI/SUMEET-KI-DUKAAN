import { useEffect, useState } from "react";
import {
  Store,
  Heart,
  UserRound,
  ShoppingBag,
  Search,
  Sun,
  Moon,
  Menu,
  ChevronDown,
  X,
  Truck,
  Smartphone,
  Banknote,
  Linkedin,
  Github,
  Globe,
  ArrowRight,
} from "lucide-react";
import { api, money, type Product } from "./api";
import { Badge, Button, Dropdown, Input, Modal } from "./ui";

type Links = {
  busy: boolean;
  all: () => void;
  home: () => void;
  account: () => void;
  saved: () => void;
  orders?: () => void;
};
type Props = Links & {
  signedIn: boolean;
  bag?: () => void;
  count: number;
  query: string;
  change: (s: string) => void;
  submit: (s: string) => void;
  show: (id: number) => void;
};
function Theme() {
  const [dark, set] = useState(
    document.documentElement.dataset.theme === "dark",
  );
  return (
    <button
      aria-label={dark ? "Use light mode" : "Use dark mode"}
      onClick={() => {
        const theme = dark ? "light" : "dark";
        document.documentElement.dataset.theme = theme;
        set(!dark);
        try {
          localStorage.setItem("store-theme", theme);
        } catch {
          /* Private browsing may block storage. */
        }
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}
function Suggestions({ query, change, submit, show, home }: Props) {
  const [open, toggle] = useState(false),
    [items, update] = useState<Product[]>([]),
    [active, move] = useState(-1);
  useEffect(() => {
    let stale = false;
    update([]);
    move(-1);
    if (!open || !query.trim()) return;
    const timer = setTimeout(() => {
      void api<{ items: Product[] }>(
        "products?" + new URLSearchParams({ q: query.trim(), page_size: "5" }),
      )
        .then((r) => {
          if (!stale) update(r.items);
        })
        .catch(() => {});
    }, 220);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, open]);
  const choose = (p: Product) => {
    toggle(false);
    change(p.name);
    show(p.id);
  };
  const expanded = open && items.length > 0;
  return (
    <form
      role="search"
      className="finder"
      onSubmit={(e) => {
        e.preventDefault();
        toggle(false);
        if (expanded && items[active]) choose(items[active]);
        else submit(query.trim());
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
      }}
    >
      <Search size={19} />
      <input
        role="combobox"
        aria-label="Search products"
        aria-expanded={expanded}
        aria-controls="matches"
        aria-autocomplete="list"
        aria-activedescendant={
          expanded && active >= 0 ? "match" + active : undefined
        }
        autoComplete="off"
        placeholder="Search products"
        maxLength={100}
        value={query}
        onFocus={() => toggle(true)}
        onChange={(e) => {
          change(e.target.value);
          toggle(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") toggle(false);
          if (items.length && ["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            move(
              e.key === "ArrowDown"
                ? (active + 1) % items.length
                : active <= 0
                  ? items.length - 1
                  : active - 1,
            );
          }
        }}
      />
      {query && (
        <button type="button" aria-label="Clear" onClick={home}>
          <X size={16} />
        </button>
      )}
      <ul className="pop" role="listbox" id="matches" hidden={!expanded}>
        {items.map((p, i) => (
          <li
            role="option"
            aria-selected={i === active}
            id={"match" + i}
            key={p.id}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(p)}
          >
            {p.name}
            <strong>{money(p.price_cents)}</strong>
          </li>
        ))}
      </ul>
    </form>
  );
}
export function Navbar(props: Props) {
  const { busy, all, home, account, bag, saved, orders, count, signedIn } =
    props;
  const [drawer, set] = useState(false);
  const links = (
    <>
      <button disabled={busy} onClick={account}>
        {signedIn ? "My profile" : "Sign in to shop"}
      </button>
      {orders && (
        <button disabled={busy} onClick={orders}>
          My orders
        </button>
      )}
      <button onClick={saved}>Wishlist</button>
    </>
  );
  return (
    <header className="mast">
      <div className="wrap mast-inner">
        <button
          className="hamburger"
          aria-label="Open menu"
          onClick={() => set(true)}
        >
          <Menu />
        </button>
        <button
          className="wordmark"
          aria-label="SUMEET KI DUKAAN"
          onClick={home}
        >
          <i>
            <Store />
          </i>
          <span>
            SUMEET KI
            <br />
            DUKAAN
          </span>
        </button>
        <Suggestions {...props} />
        <nav aria-label="Store shortcuts" className="shortcuts">
          <Theme />
          <button aria-label="Saved items" onClick={saved}>
            <Heart />
          </button>
          <div className="account-links">
            <button aria-label="Account" disabled={busy} onClick={account}>
              <UserRound />
              <span>{signedIn ? "Account" : "Sign in"}</span>
            </button>
            <Dropdown label="Account menu" icon={<ChevronDown size={16} />}>
              {links}
            </Dropdown>
          </div>
          {bag && (
            <button
              className="bag-btn"
              aria-describedby="bag-count"
              aria-label="Shopping bag"
              onClick={bag}
            >
              <ShoppingBag />
              <b aria-hidden="true">{count}</b>
            </button>
          )}
          <span id="bag-count" className="sr-only" aria-live="polite">
            {count} items
          </span>
        </nav>
        {drawer && (
          <Modal drawer title="Menu" close={() => set(false)}>
            <div className="drawer-links" onClick={() => set(false)}>
              <button onClick={all}>Shop all</button>
              {links}
            </div>
          </Modal>
        )}
      </div>
    </header>
  );
}
export function Footer({ busy, all, account, saved, orders }: Links) {
  const [preview, set] = useState(false);
  return (
    <footer className="store-footer">
      <div className="wrap">
        <div className="foot-cols">
          <div>
            <h2>Sumeet Kumar Monti</h2>
            <p>
              Designed & built by Sumeet
              <br />
              Python & FastAPI Developer
            </p>
            <div className="socials">
              {(
                [
                  [
                    "Portfolio",
                    "https://sumeet-kumar-monti.vercel.app/",
                    Globe,
                  ],
                  [
                    "LinkedIn",
                    "https://www.linkedin.com/in/sumeetkumarmonti932003/",
                    Linkedin,
                  ],
                  ["GitHub", "https://github.com/SUMEETKUMARMONTI", Github],
                ] as const
              ).map(([name, url, Icon]) => (
                <a
                  key={name}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={name}
                  title={name}
                >
                  <Icon size={19} />
                </a>
              ))}
            </div>
          </div>
          <div>
            <h3>Explore</h3>
            <button onClick={all}>Shop all</button>
            <button onClick={saved}>My wishlist</button>
            <button disabled={busy} onClick={account}>
              My account
            </button>
            {orders && (
              <button disabled={busy} onClick={orders}>
                View orders
              </button>
            )}
          </div>
          <div>
            <h3>Get in touch</h3>
            <a
              href="https://sumeet-kumar-monti.vercel.app/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Contact via portfolio ↗
            </a>
            <p>Demo checkout</p>
            <div className="payments">
              <Badge>
                <Smartphone />
                UPI
              </Badge>
              <Badge>
                <Banknote />
                COD
              </Badge>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              set(true);
              e.currentTarget.reset();
            }}
          >
            <h3>The weekly edit</h3>
            <p>Preview our newsletter with new arrivals and daily picks.</p>
            <div className="signup-row">
              <Input
                label="Email address"
                type="email"
                placeholder="you@example.com"
                required
              />
              <Button type="submit" aria-label="Preview newsletter signup">
                <ArrowRight />
              </Button>
            </div>
            <p role="status">
              {preview
                ? "Preview complete. No address was saved."
                : "Demo signup only. No emails will be sent."}
            </p>
          </form>
        </div>
        {preview && (
          <Modal title="The weekly edit" close={() => set(false)}>
            <div className="newsletter-demo">
              <p>Newsletter preview · No subscription created</p>
              <h3>Small upgrades for your day</h3>
              <p>
                Explore portable speakers for your morning playlist, desk
                accessories for work and outdoor gear for the weekend.
              </p>
              <Button
                onClick={() => {
                  set(false);
                  all();
                }}
              >
                Browse the collection <ArrowRight size={16} />
              </Button>
            </div>
          </Modal>
        )}
        <div className="foot-base">
          <span>
            © {new Date().getFullYear()} Sumeet Kumar Monti. All rights
            reserved.
          </span>
          <span>
            <Truck size={17} />
            Demo offer · Free delivery above ₹499
          </span>
        </div>
      </div>
    </footer>
  );
}
