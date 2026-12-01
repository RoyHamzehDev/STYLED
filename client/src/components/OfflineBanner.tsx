import { useSyncExternalStore } from "react";
import { RotateCw, WifiOff } from "lucide-react";
import { api } from "../api/baseApi";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import { selectServerUnreachable } from "../store/uiSlice";

// The browser's own online/offline state, read with useSyncExternalStore so the component
// re-renders when the "online"/"offline" events fire
function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}
const getIsOnline = () => navigator.onLine;

// Shown under the nav when the device is offline or the last request couldn't reach the server.
// "Retry" refetches every query on screen; coming back online does the same automatically
// (refetchOnReconnect in baseApi).
export function OfflineBanner() {
  const dispatch = useAppDispatch();
  const serverUnreachable = useAppSelector(selectServerUnreachable);
  // 3rd argument: the value when rendering outside a browser (server/static render): assume online
  const isOnline = useSyncExternalStore(subscribe, getIsOnline, () => true);

  if (isOnline && !serverUnreachable) return null;

  return (
    <div role="status" className="border-b border-accent/40 bg-accent-soft">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6 lg:px-8">
        <WifiOff className="size-5 shrink-0 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm text-ink">
          {isOnline
            ? "Can't reach the server right now. Your changes may not be saved."
            : "You're offline. Check your connection; we'll refresh when you're back."}
        </p>
        <button
          type="button"
          // Invalidating every tag refetches all the queries that are on screen
          onClick={() => dispatch(api.util.invalidateTags(["Items", "Outfits", "Wears", "DailyLooks", "Stats"]))}
          className="inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-sm font-medium text-accent-strong transition-colors duration-200 hover:bg-background"
        >
          <RotateCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Retry
        </button>
      </div>
    </div>
  );
}
