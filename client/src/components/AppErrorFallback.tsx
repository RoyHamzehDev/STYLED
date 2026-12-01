import { RefreshCw, RotateCw } from "lucide-react";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "../utils/buttons";

type FallbackProps = { error: Error; reset: () => void };

// Last line of defence: shown when something outside a page crashed (the nav, the layout).
// It doesn't rely on the app's layout or router links, which may be what broke.
export function AppErrorFallback({ error, reset }: FallbackProps) {
  return (
    <main role="alert" className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-16 text-center">
      <p className="font-display text-2xl font-semibold tracking-[0.3em] text-ink">STYLED</p>
      <div className="mt-6 h-1 w-16 rounded-full bg-accent" aria-hidden="true" />
      <h1 className="mt-6 text-3xl font-semibold text-balance md:text-4xl">Something went wrong</h1>
      <p className="mt-3 max-w-md text-ink-muted">
        The app hit an unexpected error. Try again, or reload the page if it keeps happening.
      </p>
      {import.meta.env.DEV && (
        <pre className="mt-4 w-full max-w-md overflow-x-auto rounded-control bg-surface px-3 py-2 text-left text-xs text-ink-muted">
          {error.message}
        </pre>
      )}
      <div className="mt-8 flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={reset} className={BUTTON_PRIMARY}>
          <RotateCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Try again
        </button>
        <button type="button" onClick={() => window.location.reload()} className={BUTTON_SECONDARY}>
          <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Reload page
        </button>
      </div>
    </main>
  );
}
