import { Link } from "react-router";
import type { DailyLook } from "../api/types";
import { formatDay } from "../utils/format";
import { ItemImage } from "./ItemImage";

const MAX_THUMBS = 4;

// One Daily Look in the My Looks grid: the selfie (signed link), the day, caption and items
export function LookCard({ look }: { look: DailyLook }) {
  const thumbs = look.items.slice(0, MAX_THUMBS);
  const more = look.items.length - thumbs.length;

  return (
    <Link
      to={`/looks/${look.id}`}
      className="group block overflow-hidden rounded-card border border-border bg-background shadow-md transition duration-200 ease-out hover:shadow-lg motion-safe:hover:-translate-y-0.5"
    >
      <div className="aspect-[3/4] overflow-hidden bg-surface">
        <img
          src={look.imageUrl}
          alt={`Daily Look of ${formatDay(look.postedOn)}`}
          loading="lazy"
          className="size-full object-cover transition-transform duration-300 ease-out motion-safe:group-hover:scale-[1.03]"
        />
      </div>
      <div className="space-y-2 border-t border-border p-3 md:p-4">
        <p className="text-sm font-semibold text-ink">{formatDay(look.postedOn)}</p>
        {look.caption && <p className="line-clamp-2 text-sm text-ink-muted">{look.caption}</p>}
        <ul className="flex items-center gap-1.5" aria-label={`${look.items.length} items`}>
          {thumbs.map(({ item }) => (
            <li key={item.id} className="size-8 overflow-hidden rounded-full bg-surface ring-1 ring-border" title={item.name}>
              <ItemImage src={item.imageUrl} alt="" compact className="size-full object-contain p-0.5" />
            </li>
          ))}
          {more > 0 && <li className="text-xs font-medium text-ink-muted">+{more}</li>}
        </ul>
      </div>
    </Link>
  );
}
