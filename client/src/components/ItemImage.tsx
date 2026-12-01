import { Camera, Shirt } from "lucide-react";

type ItemImageProps = {
  src: string | null;
  /** Item name for screen readers; "" when the image is decorative (the name is shown next to it) */
  alt: string;
  /** Classes for the <img> (size, object-fit, padding, hover zoom) */
  className?: string;
  /** Show the "Needs photo" badge on the placeholder (grid and outfit views) */
  showBadge?: boolean;
  /** Smaller placeholder icon, for thumbnails */
  compact?: boolean;
};

// A clothing photo, or a placeholder for items created without one (imageUrl null, e.g. an
// AI suggestion saved from an outfit photo). Fills its parent box either way.
export function ItemImage({ src, alt, className = "", showBadge = false, compact = false }: ItemImageProps) {
  if (src) return <img src={src} alt={alt} loading="lazy" className={className} />;

  return (
    <div
      {...(alt ? { role: "img", "aria-label": `${alt} (no photo yet)` } : { "aria-hidden": true })}
      className="relative flex size-full items-center justify-center bg-surface text-border-strong"
    >
      <Shirt className={compact ? "size-6" : "size-10"} strokeWidth={1.25} aria-hidden="true" />
      {showBadge && (
        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-xs font-medium text-accent-strong shadow-sm ring-1 ring-border">
          <Camera className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          Needs photo
        </span>
      )}
    </div>
  );
}
