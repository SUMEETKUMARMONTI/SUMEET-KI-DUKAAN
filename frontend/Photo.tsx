import { useState } from "react";
import { Package } from "lucide-react";
import type { Product } from "./api";
import slugs from "./slugs.json";
export default function Photo({
  p,
  index = 0,
}: {
  p: Product;
  index?: number;
}) {
  const [bad, set] = useState(false);
  if (p.images[index] && !bad)
    return (
      <img
        loading="lazy"
        decoding="async"
        src={p.images[index]}
        alt={p.name}
        onError={() => set(true)}
        referrerPolicy="no-referrer"
      />
    );
  return <Sprite slug={p.slug} name={p.name} />;
}
export function Sprite({ slug, name }: { slug: string; name: string }) {
  const i = slugs.indexOf(slug);
  if (i < 0) return <Package size={60} />;
  return (
    <div
      className="photo"
      role={name ? "img" : "presentation"}
      aria-label={name || undefined}
      style={{
        backgroundImage: "url(/" + Math.floor(i / 25) + ".webp)",
        backgroundPosition:
          (i % 5) * 25 + "% " + (Math.floor(i / 5) % 5) * 25 + "%",
      }}
    />
  );
}
