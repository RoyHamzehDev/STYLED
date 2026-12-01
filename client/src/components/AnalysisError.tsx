import { CircleAlert, ScanSearch } from "lucide-react";
import { getErrorMessage, getErrorStatus } from "../api/errors";

type AnalysisErrorProps = { error: unknown; tips: string };

// Why an analysis failed. A 400 means the AI saw no outfit (no person, a landscape...),
// which deserves tips rather than an error tone. 429/503 also showed a toast (base query).
export function AnalysisError({ error, tips }: AnalysisErrorProps) {
  if (getErrorStatus(error) === 400) {
    return (
      <div role="alert" className="mt-5 flex items-start gap-3 rounded-card border border-accent/40 bg-accent-soft p-4">
        <ScanSearch className="mt-0.5 size-5 shrink-0 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
        <div className="text-sm">
          <p className="font-medium text-ink">{getErrorMessage(error)}</p>
          <p className="mt-1 text-ink-muted">{tips}</p>
        </div>
      </div>
    );
  }
  return (
    <p role="alert" className="mt-5 flex items-start gap-2 rounded-control border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">
      <CircleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {getErrorMessage(error)}
    </p>
  );
}
