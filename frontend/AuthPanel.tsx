import { useId, useState, type ComponentProps } from "react";
import { Eye, EyeOff, MailCheck, ShieldCheck, Store } from "lucide-react";
import { validNewPassword } from "./api";

export function PasswordField({
  label,
  meter = false,
  ...props
}: ComponentProps<"input"> & { label: string; meter?: boolean }) {
  const id = useId();
  const [visible, set] = useState(false);
  const [value, change] = useState("");
  const length = Array.from(value).length;
  const valid = validNewPassword(value);
  const unique = new Set(value).size;
  const score = !value
    ? 0
    : !valid || unique < 5
      ? 1
      : length >= 20 && unique >= 10
        ? 4
        : length >= 16 && unique >= 8
          ? 3
          : 2;
  const feedback = !value
    ? "At least 12 characters, up to 72 UTF-8 bytes."
    : !valid
      ? length < 12
        ? "Use at least 12 characters."
        : "Exceeds 72 UTF-8 bytes."
      : "Estimated strength: " + ["", "Weak", "Fair", "Good", "Strong"][score];
  return (
    <div className="secret-field">
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          {...props}
          id={id}
          type={visible ? "text" : "password"}
          required
          aria-describedby={meter ? id + "-hint" : undefined}
          onChange={(e) => {
            if (meter) change(e.target.value);
          }}
        />
        <button
          type="button"
          aria-controls={id}
          aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}
          onClick={() => set(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {meter && (
        <>
          <meter
            aria-label="Estimated password strength"
            min={0}
            max={4}
            low={2}
            high={3}
            optimum={4}
            value={score}
          />
          <small id={id + "-hint"} aria-live="polite">
            {feedback}
          </small>
        </>
      )}
    </div>
  );
}

export function AuthPanel({
  admin,
  verify,
}: {
  admin: boolean;
  verify: boolean;
}) {
  const Icon = verify ? MailCheck : admin ? ShieldCheck : Store;
  return (
    <aside className="portal-art">
      <div>
        <Icon size={24} />
        <span>
          {verify
            ? "Email verification"
            : admin
              ? "Store operations"
              : "Sumeet Ki Dukaan"}
        </span>
      </div>
      <strong>
        {verify
          ? "One last step."
          : admin
            ? "Your store, at a glance."
            : "Your favourites, all in one place."}
      </strong>
      <svg
        viewBox="0 0 380 280"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      >
        <circle
          cx="190"
          cy="140"
          r="125"
          fill="currentColor"
          opacity=".08"
          stroke="none"
        />
        <path d="M12 246H366M26 260H96M275 260H339" />
        {admin ? (
          <g>
            <rect
              x="52"
              y="42"
              width="276"
              height="169"
              rx="16"
              fill="var(--deep)"
            />
            <path d="M52 73H328M165 211L154 245H226L215 211M124 245H256" />
            {[0, 1, 2].map((i) => (
              <circle
                key={i}
                cx={72 + i * 13}
                cy="58"
                r="3"
                fill="currentColor"
              />
            ))}
            {[42, 61, 53, 82, 99].map((h, i) => (
              <rect
                key={i}
                x={82 + i * 32}
                y={186 - h}
                width={18}
                height={h}
                rx="4"
                fill={i === 4 ? "var(--accent)" : "currentColor"}
              />
            ))}
            <path
              d="M277 97L315 111V143Q315 175 277 191Q239 175 239 143V111Z"
              fill="var(--deep)"
            />
            <path
              d="M258 140L271 153L297 126"
              stroke="var(--accent)"
              strokeWidth="6"
            />
          </g>
        ) : verify ? (
          <g>
            <path d="M73 115L190 30L307 115V229H73Z" fill="var(--deep)" />
            <rect
              x="101"
              y="69"
              width="178"
              height="136"
              rx="10"
              fill="currentColor"
            />
            <path d="M73 115L190 194L307 115V229H73Z" fill="var(--brand-art)" />
            <path d="M73 229L161 175M307 229L219 175" />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <circle
                key={i}
                cx={130 + i * 24}
                cy="117"
                r="6"
                fill="var(--deep)"
                stroke="none"
              />
            ))}
          </g>
        ) : (
          <g>
            <path d="M78 109V245H302V109" fill="var(--deep)" />
            <path d="M95 142H191V213H95ZM215 142H283V245H215ZM143 142V213M95 178H191M224 191V207" />
            {Array.from({ length: 7 }, (_, i) => (
              <path
                key={i}
                d={`M${85 + i * 30} 57H${115 + i * 30}L${100 + i * 36} 102V110a18 18 0 0 1 -36 0V102Z`}
                fill={i % 2 ? "var(--deep)" : "var(--accent)"}
              />
            ))}
            <path d="M37 245L42 188H104L109 245Z" fill="var(--accent)" />
            <path
              d="M57 199V179a16 16 0 0 1 32 0V199"
              stroke="var(--deep)"
              strokeWidth="4"
            />
            <path
              d="M282 246V202H342V246ZM282 202L313 180L368 199L342 202M342 246L368 230V199"
              fill="var(--deep)"
            />
          </g>
        )}
        <path
          d="M30 85V57M16 71H44M337 35V13M326 24H348"
          stroke="var(--accent)"
          strokeWidth="3"
        />
      </svg>
      <p>
        {verify
          ? "Use the latest code sent to your inbox. Keep it private."
          : admin
            ? "Authorised staff only. Use your individual administrator account."
            : "Save your wishlist, pick up where you left off and follow every order."}
      </p>
    </aside>
  );
}
