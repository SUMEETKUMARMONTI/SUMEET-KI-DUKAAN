export const validNewPassword = (password: string) =>
  Array.from(password).length >= 12 &&
  new TextEncoder().encode(password).length <= 72;
export interface Pair {
  access_token: string;
  refresh_token: string;
}
export interface Product {
  id: number;
  name: string;
  slug: string;
  description: string;
  price_cents: number;
  stock: number;
  category: { name: string; slug: string };
  images: string[];
}
export interface Line {
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price_cents: number;
  available?: boolean;
}
export interface Cart {
  currency?: string;
  items: Line[];
  total_cents: number;
}
export interface Order extends Cart {
  id: number;
  status: string;
  created_at: string;
  shipping_address: string;
}
export async function loadAccount() {
  const profile = await api<{ role: "customer" | "admin"; email: string }>(
    "auth/me",
  );
  const cart = profile.role === "customer" ? await api<Cart>("cart") : null;
  return { profile, cart };
}

const formatters = new Map<string, Intl.NumberFormat>();
export function money(n: number, currency = "INR") {
  let formatter = formatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency,
    });
    formatters.set(currency, formatter);
  }
  return formatter.format(n / 100);
}
let tokens: Pair | null = null;
let generation = 0;
export const session = (pair: Pair | null) => {
  generation++;
  refreshing = undefined;
  tokens = pair;
};
export const current = () => tokens;
let refreshing: Promise<void> | undefined;
export class ApiError extends Error {
  readonly verificationRequired: boolean;
  readonly retryAfter: number;
  constructor(message: string, response: Response) {
    super(message);
    this.verificationRequired =
      response.status === 403 &&
      response.headers.get("X-Verification-Required") === "true";
    this.retryAfter = Number(response.headers.get("Retry-After")) || 0;
  }
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  retry = true,
): Promise<T> {
  const sent = tokens;
  const started = generation;
  const res = await fetch("/api/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(sent ? { Authorization: "Bearer " + sent.access_token } : {}),
    },
    body: JSON.stringify(body),
  });
  if (res.status === 401 && sent && retry && !path.startsWith("auth/")) {
    if (tokens === sent) {
      refreshing ??= api<Pair>(
        "auth/refresh",
        "POST",
        { refresh_token: sent.refresh_token },
        false,
      )
        .then((p) => {
          if (tokens === sent) tokens = p;
        })
        .catch((e) => {
          if (tokens === sent) {
            session(null);
            window.dispatchEvent(new Event("expired"));
          }
          throw e;
        })
        .finally(() => {
          if (generation === started) refreshing = undefined;
        });
      await refreshing;
    }
    if (tokens && generation === started)
      return api<T>(path, method, body, false);
  }
  if (sent && generation !== started)
    throw Error("Session changed. Please try again.");
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok)
    throw new ApiError(
      data?.error?.message || "The shop is temporarily unavailable.",
      res,
    );
  return data;
}

export type SignupPage = "signup" | "admin-signup";

export type LoginPage = "login" | "admin-login";
export const accountPaths = {
  "verify-email": "/verify-email",
  signup: "/signup",
  "admin-signup": "/admin/signup",
  login: "/login",
  "admin-login": "/admin/login",
} as const;

export function accountPage(path: string): keyof typeof accountPaths | null {
  const route = path.replace(/\/$/, "");
  return (
    (Object.keys(accountPaths) as (keyof typeof accountPaths)[]).find(
      (page) => accountPaths[page] === route,
    ) ?? null
  );
}

export function signIn(
  page: LoginPage,
  credentials: { email: string; password: string },
) {
  const { email, password } = credentials;
  return api<Pair>(
    page === "admin-login" ? "admin/login" : "auth/login",
    "POST",
    { email: email.trim(), password },
    false,
  );
}

export async function createAccount(page: SignupPage, form: FormData) {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!validNewPassword(password))
    throw Error("Use at least 12 characters and at most 72 UTF-8 bytes.");
  if (password !== form.get("confirmation"))
    throw Error("Passwords do not match.");
  const credentials = { email, password };
  if (page === "admin-signup") {
    const invite_code = String(form.get("invite_code") ?? "").trim();
    if (!invite_code) throw Error("Enter your admin invite code.");
    await api("admin/signup", "POST", { ...credentials, invite_code }, false);
  } else {
    await api("auth/register", "POST", credentials, false);
  }
  return email;
}
