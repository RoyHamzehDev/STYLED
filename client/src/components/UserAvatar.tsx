import { useState } from "react";
import type { User } from "../api/types";

// "Jane Doe" -> "JD", "Jane" -> "J"
function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

/**
 * The user's Google profile picture, or their initials on a tan circle when there is none (or it
 * fails to load). Decorative: the name is always shown next to it, so alt="".
 *
 * @param className - size and text size, e.g. "size-9 text-sm"
 */
export function UserAvatar({ user, className = "" }: { user: Pick<User, "name" | "avatarUrl">; className?: string }) {
  const [failed, setFailed] = useState(false);
  const base = `flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`;

  if (user.avatarUrl && !failed) {
    return (
      <img
        src={user.avatarUrl}
        alt=""
        // Google's image server can refuse requests that carry a Referer from another site
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${base} bg-surface object-cover`}
      />
    );
  }
  return (
    <span aria-hidden="true" className={`${base} bg-accent font-display font-semibold text-on-accent`}>
      {getInitials(user.name)}
    </span>
  );
}
