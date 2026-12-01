import { useSearchParams } from "react-router";

// Development-only helper to SEE the error boundaries work (for testing and the presentation):
//   /wardrobe?crash=page   → this page crashes, the route boundary shows its fallback
//   /wardrobe?crash=layout → the layout crashes, the global boundary shows its fallback
// It disarms itself right after crashing, so "Try again" then renders normally. (Not on the
// first throw: React retries a failed render once before showing the boundary, and that retry
// must throw too.) In production builds import.meta.env.DEV is false and this does nothing.
const disarmed = new Set<string>();

export function DevCrash({ where }: { where: "page" | "layout" }) {
  const [params] = useSearchParams();
  if (import.meta.env.DEV && params.get("crash") === where && !disarmed.has(where)) {
    setTimeout(() => disarmed.add(where), 0);
    throw new Error(`Test crash in the ${where} (?crash=${where})`);
  }
  return null;
}
