import { useId, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { CalendarX2, Send } from "lucide-react";
import { CreateDailyLookSchema } from "@styled/shared";
import { useCreateLookMutation } from "../api/dailyLooksApi";
import { getErrorMessage, getErrorStatus, getFieldErrors } from "../api/errors";
import type { OutfitAnalysis } from "../api/types";
import { usePieceSelection } from "../hooks/usePieceSelection";
import { todayLocal } from "../utils/format";
import { AnalysisReview } from "./AnalysisReview";
import { FormAlert } from "./FormAlert";
import { StepCard } from "./StepCard";
import { SubmitButton } from "./SubmitButton";
import { TextArea } from "./TextArea";

const CAPTION_MAX = 300;
type Errors = { caption?: string; wornOn?: string };

// Steps 2 and 3 of the Daily Look page: review the AI's result, then caption, date and post.
// Rendered with key={analysis request}, so a new analysis starts from scratch.
export function LookPostForm({ photo, analysis }: { photo: File; analysis: OutfitAnalysis }) {
  const navigate = useNavigate();
  const selection = usePieceSelection(analysis);
  const [caption, setCaption] = useState("");
  const [wornOn, setWornOn] = useState(todayLocal());
  const [errors, setErrors] = useState<Errors>({});
  const [createLook, result] = useCreateLookMutation();
  const dateId = useId();
  const dateErrorId = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selection.isValid) return; // the review step already shows what's wrong

    // Same rules as the server: the shared schema for POST /api/ai/daily-look
    const parsed = CreateDailyLookSchema.safeParse({
      itemIds: selection.itemIds,
      confidences: selection.confidences,
      newItems: selection.newItems,
      caption,
      wornOn,
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if ((field === "caption" || field === "wornOn") && !next[field]) next[field] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});

    try {
      const look = await createLook({
        photo,
        itemIds: selection.itemIds,
        confidences: selection.confidences,
        newItems: selection.newItems,
        caption: caption.trim() || undefined,
        wornOn,
      }).unwrap();
      // The look page offers to add photos to the items that were just created
      navigate(`/looks/${look.id}`, { state: { newItemIds: look.newItemIds } });
    } catch (error) {
      const next: Errors = {};
      for (const { field, message } of getFieldErrors(error)) {
        if (field === "caption" || field === "wornOn") next[field] = message;
      }
      setErrors(next);
    }
  };

  const status = getErrorStatus(result.error);
  const hasFieldErrors = getFieldErrors(result.error).some((e) => e.field === "caption" || e.field === "wornOn");

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <StepCard step={2} title="Check the pieces" description="Make sure the list matches what you're wearing.">
        <AnalysisReview selection={selection} />
      </StepCard>

      <StepCard step={3} title="Post your look">
        <div className="space-y-5">
          <TextArea
            label="Caption (optional)"
            value={caption}
            onChange={setCaption}
            maxLength={CAPTION_MAX}
            placeholder="e.g. Coffee with Sam, then the museum"
            error={errors.caption}
          />

          <div className="sm:max-w-56">
            <label htmlFor={dateId} className="mb-1.5 block text-sm font-medium text-ink">
              Date worn
            </label>
            <input
              id={dateId}
              type="date"
              value={wornOn}
              max={todayLocal()}
              onChange={(e) => setWornOn(e.target.value)}
              aria-invalid={!!errors.wornOn}
              aria-describedby={errors.wornOn ? dateErrorId : undefined}
              className={`min-h-11 w-full rounded-control border bg-background px-4 py-2.5 text-base text-ink shadow-sm transition-colors duration-200 outline-none focus:ring-3 ${
                errors.wornOn ? "border-danger focus:ring-danger/15" : "border-border hover:border-border-strong focus:border-accent-strong focus:ring-accent/30"
              }`}
            />
            {errors.wornOn && (
              <p id={dateErrorId} className="mt-1.5 text-sm text-danger">
                {errors.wornOn}
              </p>
            )}
          </div>

          {/* 409: one Daily Look per day. Explain it and point to the existing look. */}
          {status === 409 ? (
            <div role="alert" className="flex items-start gap-3 rounded-card border border-accent/40 bg-accent-soft p-4 text-sm">
              <CalendarX2 className="mt-0.5 size-5 shrink-0 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
              <div>
                <p className="font-medium text-ink">{getErrorMessage(result.error)}</p>
                <p className="mt-1 text-ink-muted">
                  You can post one look per day. Pick another date, or{" "}
                  <Link to="/looks" className="font-medium text-accent-strong underline-offset-4 hover:underline">
                    see your looks
                  </Link>
                  .
                </p>
              </div>
            </div>
          ) : (
            result.error && !hasFieldErrors && <FormAlert message={getErrorMessage(result.error)} />
          )}

          <div className="sm:w-56">
            <SubmitButton isLoading={result.isLoading} loadingLabel="Posting...">
              <Send className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Post look
            </SubmitButton>
          </div>
        </div>
      </StepCard>
    </form>
  );
}
