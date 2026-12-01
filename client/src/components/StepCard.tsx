import type { ReactNode } from "react";

type StepCardProps = { step: number; title: string; description?: string; children: ReactNode };

// A numbered step of a multi-step page (Daily Look, outfit from photo)
export function StepCard({ step, title, description, children }: StepCardProps) {
  return (
    <section className="rounded-panel border border-border bg-background p-5 shadow-md sm:p-8">
      <div className="mb-5 flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent font-display text-sm font-semibold text-on-accent"
        >
          {step}
        </span>
        <div>
          <h2 className="text-xl font-semibold">
            <span className="sr-only">Step {step}: </span>
            {title}
          </h2>
          {description && <p className="mt-1 text-sm text-ink-muted">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}
