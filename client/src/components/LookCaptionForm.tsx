import { useState, type FormEvent } from "react";
import { UpdateDailyLookSchema } from "@styled/shared";
import { useUpdateLookCaptionMutation } from "../api/dailyLooksApi";
import { getErrorMessage, getFieldErrors } from "../api/errors";
import type { DailyLook } from "../api/types";
import { BUTTON_SECONDARY } from "../utils/buttons";
import { FormAlert } from "./FormAlert";
import { SubmitButton } from "./SubmitButton";
import { TextArea } from "./TextArea";

// Inline caption editor on the look page (GraphQL updateDailyLook). An empty caption removes it.
export function LookCaptionForm({ look, onDone }: { look: DailyLook; onDone: () => void }) {
  const [caption, setCaption] = useState(look.caption ?? "");
  const [error, setError] = useState<string>();
  const [updateCaption, result] = useUpdateLookCaptionMutation();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Shared schema: trims, max 300 characters, "" → null
    const parsed = UpdateDailyLookSchema.safeParse({ id: look.id, caption });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    try {
      await updateCaption({ id: look.id, caption: parsed.data.caption }).unwrap();
      onDone();
    } catch (err) {
      setError(getFieldErrors(err)[0]?.message);
    }
  };

  const bannerError = result.error && getFieldErrors(result.error).length === 0 ? getErrorMessage(result.error) : undefined;

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      {bannerError && <FormAlert message={bannerError} />}
      <TextArea label="Caption" value={caption} onChange={setCaption} maxLength={300} placeholder="Leave empty to remove it" error={error} />
      <div className="flex gap-2 sm:justify-end">
        <button type="button" onClick={onDone} disabled={result.isLoading} className={`${BUTTON_SECONDARY} flex-1 sm:flex-none`}>
          Cancel
        </button>
        <div className="flex-1 sm:w-36 sm:flex-none">
          <SubmitButton isLoading={result.isLoading} loadingLabel="Saving...">
            Save
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
