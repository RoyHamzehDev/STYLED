import { LoaderCircle, Sparkles } from "lucide-react";
import { BUTTON_PRIMARY } from "../utils/buttons";

type AnalyseButtonProps = { onClick: () => void; isLoading: boolean; label: string };

// The "find my items" button of the photo pages. The analysis takes several seconds
// (two AI calls), so the loading state says so.
export function AnalyseButton({ onClick, isLoading, label }: AnalyseButtonProps) {
  return (
    <div className="mt-5">
      <button type="button" onClick={onClick} disabled={isLoading} className={`${BUTTON_PRIMARY} w-full sm:w-auto`}>
        {isLoading ? (
          <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />
        ) : (
          <Sparkles className="size-4" strokeWidth={1.75} aria-hidden="true" />
        )}
        {isLoading ? "Looking at your outfit..." : label}
      </button>
      {isLoading && (
        <p role="status" className="mt-2 text-sm text-ink-muted">
          This usually takes 5 to 15 seconds.
        </p>
      )}
    </div>
  );
}
