import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  LoaderCircle,
  PackageOpen,
  Star,
  X,
} from "lucide-react";

type Content = { children: ReactNode };
export function Button({
  variant = "primary",
  loading,
  children,
  disabled,
  className = "",
  ...props
}: ComponentProps<"button"> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || loading}
      aria-busy={loading}
      className={"ui-btn " + variant + " " + className}
    >
      {loading && <LoaderCircle className="animate-spin" size={16} />}
      {children}
    </button>
  );
}
type Field = { label: string; error?: string; hint?: string };
function FieldLabel({
  label,
  error,
  hint,
  children,
  id,
}: Field & Content & { id: string }) {
  return (
    <label className="field">
      {label}
      {children}
      <small id={id} role={error ? "alert" : undefined}>
        {error || hint}
      </small>
    </label>
  );
}
export function Input({
  label,
  error,
  hint,
  ...props
}: Field & ComponentProps<"input">) {
  const id = useId();
  return (
    <FieldLabel {...{ label, error, hint, id }}>
      <input {...props} aria-invalid={!!error} aria-describedby={id} />
    </FieldLabel>
  );
}
export function Select({
  label,
  error,
  hint,
  ...props
}: Field & ComponentProps<"select">) {
  const id = useId();
  return (
    <FieldLabel {...{ label, error, hint, id }}>
      <select {...props} aria-invalid={!!error} aria-describedby={id} />
    </FieldLabel>
  );
}
export function Modal({
  title,
  children,
  close,
  drawer = false,
}: Content & { title: string; close: () => void; drawer?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={drawer ? "drawer" : ""}
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <div className="row">
          <h2>{title}</h2>
          <Button variant="ghost" aria-label="Close" onClick={close}>
            <X />
          </Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Toast({
  children,
  dismiss,
}: Content & { dismiss?: () => void }) {
  return (
    <div
      role={dismiss ? "alert" : "status"}
      className={dismiss ? "toast warning" : "toast"}
    >
      {!dismiss && <Check size={17} />}
      {children}
      {dismiss && (
        <button aria-label="Dismiss" onClick={dismiss}>
          <X />
        </button>
      )}
    </div>
  );
}
export function Badge({ children }: Content) {
  return <span className="ui-badge">{children}</span>;
}
export function Card({ children }: Content) {
  return <div className="ui-card">{children}</div>;
}
export function Tabs({
  items,
  label,
}: {
  items: Record<string, ReactNode>;
  label: string;
}) {
  const keys = Object.keys(items),
    [active, set] = useState(0),
    id = useId();
  return (
    <>
      <div role="tablist" aria-label={label} className="ui-tabs">
        {keys.map((k, i) => (
          <button
            key={k}
            role="tab"
            id={id + i}
            aria-controls={id + "panel"}
            aria-selected={i === active}
            tabIndex={i === active ? 0 : -1}
            onClick={() => set(i)}
            onKeyDown={(e) => {
              const n = keys.length,
                target = (
                  {
                    ArrowLeft: (i + n - 1) % n,
                    ArrowRight: (i + 1) % n,
                    Home: 0,
                    End: n - 1,
                  } as Record<string, number>
                )[e.key];
              if (target !== undefined) {
                e.preventDefault();
                set(target);
                document.getElementById(id + target)?.focus();
              }
            }}
          >
            {k}
          </button>
        ))}
      </div>
      <div
        id={id + "panel"}
        role="tabpanel"
        tabIndex={0}
        aria-labelledby={id + active}
      >
        {items[keys[active]]}
      </div>
    </>
  );
}
export function Dropdown({
  label,
  icon,
  children,
}: Content & { label: string; icon: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        ref.current.open = false;
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, []);
  return (
    <details
      ref={ref}
      className="dropdown"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          ref.current!.open = false;
          ref.current!.querySelector("summary")?.focus();
        }
      }}
    >
      <summary aria-label={label}>{icon}</summary>
      <div className="pop" onClick={() => (ref.current!.open = false)}>
        {children}
      </div>
    </details>
  );
}
export function Pagination({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (p: number) => void;
}) {
  return (
    <nav className="pager" aria-label="Product pages">
      <Button
        variant="secondary"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <ArrowLeft />
      </Button>
      {page} / {pages}
      <Button
        variant="secondary"
        aria-label="Next page"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        <ArrowRight />
      </Button>
    </nav>
  );
}
export function Breadcrumb({
  items,
}: {
  items: { label: string; go?: () => void }[];
}) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="crumbs">
        {items.map(({ label, go }, i) => (
          <li key={i}>
            {i > 0 && <ChevronRight size={14} />}
            {go ? (
              <button onClick={go}>{label}</button>
            ) : (
              <span aria-current="page">{label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
export function Skeleton({ label = "Loading" }: { label?: string } = {}) {
  return (
    <div role="status" aria-label={label} className="cards">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  );
}
export function EmptyState({ title, children }: Content & { title: string }) {
  return (
    <div className="ui-empty">
      <PackageOpen />
      <strong>{title}</strong>
      {children}
    </div>
  );
}
export function StarRating({
  value,
  onRate,
}: {
  value: number;
  onRate?: (n: number) => void;
}) {
  return (
    <div
      className="stars"
      role={onRate ? "group" : "img"}
      aria-label={value + " out of 5 stars"}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const star = (
          <Star
            size={18}
            fill={n <= Math.round(value) ? "currentColor" : "none"}
          />
        );
        return onRate ? (
          <button
            type="button"
            key={n}
            aria-label={n + " stars"}
            aria-pressed={value === n}
            onClick={() => onRate(n)}
          >
            {star}
          </button>
        ) : (
          <span key={n}>{star}</span>
        );
      })}
    </div>
  );
}
