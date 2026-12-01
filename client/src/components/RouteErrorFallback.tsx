import { Link } from "react-router";
import { House, RotateCw, TriangleAlert } from "lucide-react";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "../utils/buttons";

type FallbackProps = { error: Error; reset: () => void };

// Shown in place of ONE page when it crashes while rendering. The nav stays usable, so the
// user can retry this page or go somewhere else.
export function RouteErrorFallback({ error, reset }: FallbackProps) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-danger-soft text-danger">
        <TriangleAlert className="size-7" strokeWidth={1.5} aria-hidden="true" />
      </span>
      <h1 className="mt-5 text-2xl font-semibold">This page ran into a problem</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Something unexpected happened while showing it. Your wardrobe is safe; try again, or go back home.
      </p>
      {/* Technical details only in development builds */}
      {import.meta.env.DEV && (
        <pre className="mt-4 w-full overflow-x-auto rounded-control bg-surface px-3 py-2 text-left text-xs text-ink-muted">
          {error.message}
        </pre>
      )}
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={reset} className={BUTTON_PRIMARY}>
          <RotateCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Try again
        </button>
        <Link to="/" className={BUTTON_SECONDARY}>
          <House className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Back to home
        </Link>
      </div>
    </div>
  );
}
