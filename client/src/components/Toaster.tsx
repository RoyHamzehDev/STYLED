import { useEffect } from "react";
import { CircleAlert, CircleCheck, Info, X, type LucideIcon } from "lucide-react";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import { selectToasts, toastDismissed, type Toast, type ToastKind } from "../store/uiSlice";

const DURATION_MS: Record<ToastKind, number> = { success: 4000, info: 5000, error: 7000 };

const KIND_STYLE: Record<ToastKind, { icon: LucideIcon; iconClass: string }> = {
  success: { icon: CircleCheck, iconClass: "text-success" },
  info: { icon: Info, iconClass: "text-accent-strong" },
  error: { icon: CircleAlert, iconClass: "text-danger" },
};

// Renders the toast queue from uiSlice. Bottom of the screen on phones, bottom-right on desktop.
// aria-live: screen readers announce new toasts without moving the focus.
export function Toaster() {
  const toasts = useAppSelector(selectToasts);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:items-end"
    >
      {toasts.map((toast) => (
        <ToastMessage key={toast.id} toast={toast} />
      ))}
    </div>
  );
}

function ToastMessage({ toast }: { toast: Toast }) {
  const dispatch = useAppDispatch();
  const { icon: Icon, iconClass } = KIND_STYLE[toast.kind];

  // Disappears on its own; errors stay longer so there is time to read them
  useEffect(() => {
    const timer = setTimeout(() => dispatch(toastDismissed(toast.id)), DURATION_MS[toast.kind]);
    return () => clearTimeout(timer);
  }, [dispatch, toast.id, toast.kind]);

  return (
    // starting: = the style the toast starts from when it appears (CSS @starting-style), so it
    // fades in and rises 8px; reduced-motion users get it instantly (index.css)
    <div
      role={toast.kind === "error" ? "alert" : "status"}
      className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-card border border-border bg-background py-3 pr-2 pl-4 shadow-lg transition duration-200 ease-out starting:translate-y-2 starting:opacity-0"
    >
      <Icon className={`mt-0.5 size-5 shrink-0 ${iconClass}`} strokeWidth={1.75} aria-hidden="true" />
      <p className="min-w-0 flex-1 py-0.5 text-sm text-ink">{toast.message}</p>
      <button
        type="button"
        onClick={() => dispatch(toastDismissed(toast.id))}
        aria-label="Dismiss notification"
        className="-my-1 flex size-9 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors duration-200 hover:bg-surface hover:text-ink"
      >
        <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}
