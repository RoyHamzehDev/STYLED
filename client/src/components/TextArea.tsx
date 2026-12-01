import { useId } from "react";
import { CircleAlert } from "lucide-react";

type TextAreaProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  placeholder?: string;
  error?: string;
};

// A multi-line input styled like FormField, with a live character counter
export function TextArea({ label, value, onChange, maxLength, placeholder, error }: TextAreaProps) {
  const id = useId();
  const errorId = useId();
  const counterId = useId();

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        <span id={counterId} className="text-xs text-ink-muted tabular-nums">
          {value.length}/{maxLength}
        </span>
      </div>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={maxLength}
        rows={3}
        placeholder={placeholder}
        aria-invalid={!!error}
        aria-describedby={[counterId, error ? errorId : ""].filter(Boolean).join(" ")}
        className={`w-full resize-y rounded-control border bg-background px-4 py-2.5 text-base text-ink shadow-sm transition-colors duration-200 outline-none placeholder:text-ink-muted focus:ring-3 ${
          error ? "border-danger focus:ring-danger/15" : "border-border hover:border-border-strong focus:border-accent-strong focus:ring-accent/30"
        }`}
      />
      {error && (
        <p id={errorId} className="mt-1.5 flex items-center gap-1.5 text-sm text-danger">
          <CircleAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}
