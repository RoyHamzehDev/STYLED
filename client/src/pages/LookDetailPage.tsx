import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ArrowLeft, Camera, CalendarDays, Layers, Lock, Pencil, Trash2 } from "lucide-react";
import { SIGNED_URL_POLLING } from "../api/baseApi";
import { useDeleteLookMutation, useGetLookQuery } from "../api/dailyLooksApi";
import { getErrorMessage, getErrorStatus } from "../api/errors";
import type { DailyLook } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ErrorState } from "../components/ErrorState";
import { ItemImage } from "../components/ItemImage";
import { LoadingState } from "../components/LoadingState";
import { LookCaptionForm } from "../components/LookCaptionForm";
import { NotFoundMessage } from "../components/NotFoundMessage";
import { BUTTON_SECONDARY } from "../utils/buttons";
import { confidenceLabel, formatDay, formatEnum } from "../utils/format";
import { parseId } from "../utils/parseId";

const notFound = <NotFoundMessage title="Look not found" linkTo="/looks" linkLabel="Back to your looks" />;

// /looks/:id: one Daily Look with its private photo, caption (editable) and items
export function LookDetailPage() {
  const id = parseId(useParams().id);

  return (
    <div className="mx-auto max-w-5xl">
      <Link
        to="/looks"
        className="-ml-3 inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-sm text-ink-muted transition-colors duration-200 hover:bg-surface hover:text-ink"
      >
        <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
        Back to my looks
      </Link>
      {id === null ? notFound : <LookDetail id={id} />}
    </div>
  );
}

function LookDetail({ id }: { id: number }) {
  const lookQuery = useGetLookQuery(id, SIGNED_URL_POLLING);

  if (lookQuery.isLoading) return <LoadingState message="Loading your look..." />;
  if (lookQuery.isError || !lookQuery.data) {
    if (getErrorStatus(lookQuery.error) === 404) return notFound;
    return <ErrorState message={getErrorMessage(lookQuery.error)} onRetry={() => void lookQuery.refetch()} />;
  }
  return <LookContent look={lookQuery.data} />;
}

function LookContent({ look }: { look: DailyLook }) {
  const navigate = useNavigate();
  // Set by the Daily Look page right after posting: the items it created without a photo
  const newItemIds = (useLocation().state as { newItemIds?: number[] } | null)?.newItemIds ?? [];
  const needPhoto = look.items.filter(({ item }) => newItemIds.includes(item.id) && !item.imageUrl);
  const [isEditing, setIsEditing] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deleteLook, deleteResult] = useDeleteLookMutation();

  const confirmDelete = () => {
    deleteLook(look.id)
      .unwrap()
      .then(() => navigate("/looks", { replace: true }))
      .catch(() => {}); // shown in the dialog
  };

  return (
    <div className="mt-2 grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-8">
      <div className="overflow-hidden rounded-panel border border-border bg-surface shadow-md md:self-start">
        <img src={look.imageUrl} alt={`Daily Look of ${formatDay(look.postedOn)}`} className="max-h-[75vh] w-full object-contain" />
      </div>

      <div className="space-y-6">
        <section className="rounded-panel border border-border bg-background p-5 shadow-md sm:p-6">
          <h1 className="flex items-center gap-2 text-2xl font-semibold md:text-3xl">
            <CalendarDays className="size-6 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
            {formatDay(look.postedOn)}
          </h1>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-muted">
            <Lock className="size-4 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
            Private: only you can see this look.
          </p>

          <div className="mt-5 border-t border-border pt-5">
            {isEditing ? (
              <LookCaptionForm look={look} onDone={() => setIsEditing(false)} />
            ) : (
              <>
                <p className={look.caption ? "text-ink" : "text-ink-muted italic"}>{look.caption ?? "No caption"}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setIsEditing(true)} className={BUTTON_SECONDARY}>
                    <Pencil className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    {look.caption ? "Edit caption" : "Add caption"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      deleteResult.reset();
                      setIsDeleteOpen(true);
                    }}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-danger/40 px-5 text-sm font-medium text-danger transition-colors duration-200 hover:border-danger hover:bg-danger-soft sm:ml-auto"
                  >
                    <Trash2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    Delete look
                  </button>
                </div>
              </>
            )}
          </div>
        </section>

        {needPhoto.length > 0 && (
          <section className="rounded-card border border-accent/40 bg-accent-soft p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-ink">
              <Camera className="size-4 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
              {needPhoto.length === 1 ? "1 new item needs a photo" : `${needPhoto.length} new items need a photo`}
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {needPhoto.map(({ item }) => (
                <li key={item.id}>
                  <Link
                    to={`/wardrobe/${item.id}/edit`}
                    className="inline-flex min-h-10 items-center rounded-full bg-background px-3 text-sm font-medium text-accent-strong ring-1 ring-border transition-colors duration-200 hover:bg-surface"
                  >
                    Add photo: {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-panel border border-border bg-background p-5 shadow-md sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              <Layers className="size-5 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
              What you wore
            </h2>
            <Link to={`/outfits/${look.outfit.id}`} className="text-sm font-medium text-accent-strong underline-offset-4 hover:underline">
              View outfit
            </Link>
          </div>
          <ul className="mt-4 space-y-2">
            {look.items.map(({ item, confidence }) => (
              <li key={item.id} className="flex items-center gap-3 rounded-card border border-border bg-surface p-2 pr-3">
                <div className="size-14 shrink-0 overflow-hidden rounded-control bg-background ring-1 ring-border">
                  <ItemImage src={item.imageUrl} alt="" compact className="size-full object-contain p-1" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.name}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {formatEnum(item.category)} · {confidence >= 1 ? "Added by you" : `AI: ${confidenceLabel(confidence).toLowerCase()}`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <ConfirmDialog
        open={isDeleteOpen}
        title="Delete this look?"
        message="The photo is deleted and this day is removed from your wear history. The clothes stay in your wardrobe."
        confirmLabel="Delete"
        isLoading={deleteResult.isLoading}
        errorMessage={deleteResult.error && getErrorMessage(deleteResult.error)}
        onConfirm={confirmDelete}
        onCancel={() => setIsDeleteOpen(false)}
      />
    </div>
  );
}
