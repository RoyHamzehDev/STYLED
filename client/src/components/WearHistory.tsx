import { useState } from "react";
import { CalendarCheck, CircleAlert, History, LoaderCircle, X } from "lucide-react";
import { getErrorMessage } from "../api/errors";
import type { OutfitWear } from "../api/types";
import { useGetOutfitWearsQuery, useLogWearMutation, useRemoveWearMutation } from "../api/wearsApi";
import { BUTTON_PRIMARY } from "../utils/buttons";
import { formatDay, todayLocal } from "../utils/format";
import { ConfirmDialog } from "./ConfirmDialog";

// "I wore this today" + the outfit's wear history (GraphQL logWear / outfit.wears / removeWear).
// Logging or removing a wear updates the items' wear counts (database trigger) and the insights:
// the mutations invalidate the Wears, Items, Stats and Outfits tags.
export function WearHistory({ outfitId }: { outfitId: number }) {
  const wearsQuery = useGetOutfitWearsQuery(outfitId);
  const [logWear, logResult] = useLogWearMutation();
  const [removeWear, removeResult] = useRemoveWearMutation();
  const [toRemove, setToRemove] = useState<OutfitWear | null>(null);

  const today = todayLocal();
  const wears = wearsQuery.data ?? [];
  const wornToday = wears.some((wear) => wear.wornOn === today);

  const confirmRemove = () => {
    if (!toRemove) return;
    removeWear(toRemove.id)
      .unwrap()
      .then(() => setToRemove(null))
      .catch(() => {}); // a toast says it failed (store/toastListeners.ts)
  };

  return (
    <section aria-labelledby="wears-heading" className="rounded-panel border border-border bg-background p-5 shadow-md sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="wears-heading" className="flex items-center gap-2 text-xl font-semibold">
          <History className="size-5 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
          Wear history
        </h2>
        {wearsQuery.data && (
          <span className="text-sm text-ink-muted">
            Worn {wears.length} {wears.length === 1 ? "time" : "times"}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => void logWear({ outfitId, wornOn: today })}
        disabled={wornToday || logResult.isLoading || !wearsQuery.data}
        className={`${BUTTON_PRIMARY} mt-4 w-full`}
      >
        {logResult.isLoading ? (
          <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />
        ) : (
          <CalendarCheck className="size-4" strokeWidth={1.75} aria-hidden="true" />
        )}
        {wornToday ? "Worn today" : "I wore this today"}
      </button>
      {logResult.error && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-sm text-danger">
          <CircleAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {getErrorMessage(logResult.error)}
        </p>
      )}

      {wearsQuery.isLoading ? (
        <p role="status" className="mt-5 text-sm text-ink-muted">
          Loading wear history...
        </p>
      ) : wearsQuery.isError ? (
        <div role="alert" className="mt-5 flex items-center justify-between gap-3 rounded-control bg-danger-soft px-3 py-2.5 text-sm text-danger">
          {getErrorMessage(wearsQuery.error)}
          <button type="button" onClick={() => void wearsQuery.refetch()} className="min-h-10 shrink-0 rounded-control px-3 font-medium underline-offset-4 hover:underline">
            Retry
          </button>
        </div>
      ) : wears.length === 0 ? (
        <p className="mt-5 text-sm text-ink-muted">Not worn yet. Tap the button the next time you wear it.</p>
      ) : (
        <ul className="mt-5 divide-y divide-border">
          {wears.map((wear) => (
            <li key={wear.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{formatDay(wear.wornOn)}</p>
                {wear.note && <p className="truncate text-xs text-ink-muted">{wear.note}</p>}
              </div>
              <button
                type="button"
                onClick={() => {
                  removeResult.reset();
                  setToRemove(wear);
                }}
                aria-label={`Remove the wear of ${formatDay(wear.wornOn)}`}
                className="flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors duration-200 hover:bg-danger-soft hover:text-danger"
              >
                <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={toRemove !== null}
        title="Remove this wear?"
        message={`${toRemove ? formatDay(toRemove.wornOn) : ""} is removed from the history and the items' wear counts. If a Daily Look logged it, that look is deleted too.`}
        confirmLabel="Remove"
        isLoading={removeResult.isLoading}
        errorMessage={removeResult.error && getErrorMessage(removeResult.error)}
        onConfirm={confirmRemove}
        onCancel={() => setToRemove(null)}
      />
    </section>
  );
}
