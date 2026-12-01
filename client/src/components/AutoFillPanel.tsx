import { CircleAlert, CircleCheck, LoaderCircle, Sparkles } from "lucide-react";
import { BUTTON_DARK } from "../utils/buttons";
import { confidenceLabel } from "../utils/format";

type AutoFillPanelProps = {
  /** A photo is picked or already saved, so there is something to analyse */
  canRun: boolean;
  isRunning: boolean;
  /** "Uploading" or "Analysing": which step is running */
  step: "upload" | "analyse" | null;
  errorMessage?: string;
  /** Set after a successful auto-fill */
  filledConfidence: number | null;
  onRun: () => void;
};

// "Auto-fill with AI" under the photo of the add/edit item form. The AI only pre-fills the
// fields; nothing is saved until the user submits the form, and every field stays editable.
export function AutoFillPanel({ canRun, isRunning, step, errorMessage, filledConfidence, onRun }: AutoFillPanelProps) {
  return (
    <div className="rounded-card border border-accent/40 bg-accent-soft p-4 sm:max-w-sm">
      <div className="flex items-start gap-3">
        <Sparkles className="mt-0.5 size-5 shrink-0 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">Let the AI stylist fill in the details</p>
          <p className="mt-0.5 text-sm text-ink-muted">
            {canRun ? "Name, category, colors, styles and seasons from your photo." : "Add a photo first."}
          </p>
        </div>
      </div>

      <button type="button" onClick={onRun} disabled={!canRun || isRunning} className={`${BUTTON_DARK} mt-3 w-full`}>
        {isRunning ? (
          <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />
        ) : (
          <Sparkles className="size-4" strokeWidth={1.75} aria-hidden="true" />
        )}
        {isRunning ? (step === "upload" ? "Uploading photo..." : "Analysing photo...") : "Auto-fill with AI"}
      </button>

      {/* aria-live: the result is announced when the analysis finishes */}
      <div aria-live="polite">
        {errorMessage && (
          <p className="mt-3 flex items-start gap-1.5 text-sm text-danger">
            <CircleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {errorMessage}
          </p>
        )}
        {filledConfidence !== null && !errorMessage && (
          <p className="mt-3 flex items-start gap-1.5 text-sm text-ink">
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" strokeWidth={1.75} aria-hidden="true" />
            Filled in ({confidenceLabel(filledConfidence).toLowerCase()}). Check the details and change anything that's off.
          </p>
        )}
      </div>
    </div>
  );
}
