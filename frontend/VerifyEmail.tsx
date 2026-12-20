import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "./api";

type Props = {
  initialEmail: string;
  sentAt: number;
  onVerified: () => void;
  onLogin: () => void;
};

export default function VerifyEmail({
  initialEmail,
  sentAt,
  onVerified,
  onLogin,
}: Props) {
  const [email, setEmail] = useState(initialEmail);
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [until, setUntil] = useState(sentAt ? sentAt + 60000 : 0);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fields = useRef<(HTMLInputElement | null)[]>([]);
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [remaining, until]);
  function write(index: number, value: string) {
    const input = value.replace(/[^0-9]/g, "").slice(0, 6);
    if (value && !input) return;
    if (input.length === 6) index = 0;
    const next = digits.slice();
    next.splice(
      index,
      input.length || 1,
      ...(input || " ").split("").map((d) => d.trim()),
    );
    setDigits(next.slice(0, 6));
    setError("");
    if (input) fields.current[Math.min(5, index + input.length)]?.focus();
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const resend =
      (e.nativeEvent as SubmitEvent).submitter?.getAttribute("name") ===
      "resend";
    const code = digits.join("");
    if (resend && remaining) return;
    if (!resend && code.length !== 6) {
      setError("Enter all six digits.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (resend) {
        await api("auth/resend-otp", "POST", { email: email.trim() });
        setUntil(Date.now() + 60000);
        setNow(Date.now());
        setDigits(Array(6).fill(""));
        fields.current[0]?.focus();
        setNotice(
          "If verification is pending, check your inbox for a new code.",
        );
      } else {
        await api("auth/verify-email", "POST", { email: email.trim(), code });
        onVerified();
      }
    } catch (err) {
      if (err instanceof ApiError && resend && err.retryAfter > 0) {
        setNow(Date.now());
        setUntil(Date.now() + err.retryAfter * 1000);
      }
      if (!resend && err instanceof ApiError) {
        setDigits(Array(6).fill(""));
        fields.current[0]?.focus();
      }
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="stack join" method="post" onSubmit={submit}>
      <div>
        <span className="join-tag">EMAIL VERIFICATION</span>
        <h1>Verify your email</h1>
        <p>
          Enter the six-digit code from your inbox. It expires in 10 minutes.
          You have five attempts per code.
        </p>
      </div>
      <label>
        Email address
        <input
          type="email"
          autoComplete="email"
          required
          readOnly={!!initialEmail}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <fieldset>
        <legend>Verification code</legend>
        <div className="otp-digits">
          {digits.map((digit, i) => (
            <input
              key={i}
              ref={(el) => {
                fields.current[i] = el;
              }}
              type="text"
              autoFocus={i === 0 && !!initialEmail}
              aria-invalid={!!error}
              inputMode="numeric"
              aria-label={"Digit " + (i + 1)}
              autoComplete={i === 0 ? "one-time-code" : "off"}
              value={digit}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => write(i, e.target.value)}
              onPaste={(e) => {
                e.preventDefault();
                write(i, e.clipboardData.getData("text"));
              }}
              onKeyDown={(e) => {
                if (e.key === "Backspace" && !digit && i > 0) {
                  e.preventDefault();
                  write(i - 1, "");
                  fields.current[i - 1]?.focus();
                }
                if (e.key === "ArrowLeft") fields.current[i - 1]?.focus();
                if (e.key === "ArrowRight") fields.current[i + 1]?.focus();
              }}
            />
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="otp-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <button type="submit" disabled={busy} className="primary">
        Verify email
      </button>
      <div className="join-links">
        <button name="resend" type="submit" disabled={busy || remaining > 0}>
          {remaining ? "Resend in " + remaining + "s" : "Resend code"}
        </button>
        <button type="button" disabled={busy} onClick={onLogin}>
          Return to sign in
        </button>
      </div>
    </form>
  );
}
