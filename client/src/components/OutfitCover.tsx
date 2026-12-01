import { useState } from "react";
import { CircleAlert, ImagePlus, ImageUp, LoaderCircle, Lock } from "lucide-react";
import { getErrorMessage } from "../api/errors";
import { useSetOutfitCoverMutation } from "../api/outfitsApi";
import type { Outfit } from "../api/types";
import { ACCEPTED_IMAGE_TYPES, validateImageFile } from "../utils/imageFile";

const BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-control border border-border bg-background px-5 text-sm font-medium text-ink transition-colors duration-200 hover:border-border-strong hover:bg-surface has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-strong has-disabled:cursor-not-allowed has-disabled:opacity-50";

// The outfit's private cover photo (signed link) with "Add/Replace cover" (PUT /api/outfits/:id/cover).
// The server deletes the old image from Cloudinary once the new one is saved.
export function OutfitCover({ outfit }: { outfit: Outfit }) {
  const [setCover, result] = useSetOutfitCoverMutation();
  const [fileError, setFileError] = useState<string>();

  const pick = (file: File | undefined) => {
    if (!file) return;
    const invalid = validateImageFile(file);
    setFileError(invalid ?? undefined);
    if (!invalid) void setCover({ id: outfit.id, photo: file });
  };

  const error = fileError ?? (result.error ? getErrorMessage(result.error) : undefined);

  return (
    <section aria-labelledby="cover-heading" className="rounded-panel border border-border bg-background p-5 shadow-md sm:p-6">
      <h2 id="cover-heading" className="text-xl font-semibold">
        Cover photo
      </h2>
      <div className="relative mt-4 aspect-[4/3] overflow-hidden rounded-card bg-surface">
        {outfit.coverImageUrl ? (
          <img src={outfit.coverImageUrl} alt={`Cover of ${outfit.name}`} className="size-full object-cover" />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 text-sm text-ink-muted">
            <ImagePlus className="size-8 text-border-strong" strokeWidth={1.25} aria-hidden="true" />
            No cover yet
          </div>
        )}
        {result.isLoading && (
          <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-background/80 text-sm font-medium text-ink">
            <LoaderCircle className="size-5 animate-spin text-accent-strong" strokeWidth={2} aria-hidden="true" />
            Uploading...
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className={BUTTON}>
          <input
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(",")}
            disabled={result.isLoading}
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = "";
            }}
            className="sr-only"
          />
          <ImageUp className="size-4" strokeWidth={1.75} aria-hidden="true" />
          {outfit.coverImageUrl ? "Replace cover" : "Add a cover photo"}
        </label>
        <span className="flex items-center gap-1.5 text-xs text-ink-muted">
          <Lock className="size-3.5 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
          Only you can see it
        </span>
      </div>
      {error && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-sm text-danger">
          <CircleAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {error}
        </p>
      )}
    </section>
  );
}
