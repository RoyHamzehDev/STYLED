import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, CalendarDays, Camera, Layers, Pencil, Shirt, Tag, Trash2 } from "lucide-react";
import { SIGNED_URL_POLLING } from "../api/baseApi";
import { getErrorMessage, getErrorStatus } from "../api/errors";
import { useDeleteOutfitMutation, useGetOutfitQuery, useToggleFavoriteMutation } from "../api/outfitsApi";
import type { Outfit } from "../api/types";
import { ColorDots } from "../components/ColorDots";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { FavoriteButton } from "../components/FavoriteButton";
import { ItemImage } from "../components/ItemImage";
import { LoadingState } from "../components/LoadingState";
import { NotFoundMessage } from "../components/NotFoundMessage";
import { OutfitCover } from "../components/OutfitCover";
import { OutfitInfoForm } from "../components/OutfitInfoForm";
import { WearHistory } from "../components/WearHistory";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "../utils/buttons";
import { parseId } from "../utils/parseId";
import { formatDate, formatEnum } from "../utils/format";

const notFound = <NotFoundMessage title="Outfit not found" linkTo="/outfits" linkLabel="Back to your outfits" />;

export function OutfitDetailPage() {
  const id = parseId(useParams().id);

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        to="/outfits"
        className="-ml-3 inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-sm text-ink-muted transition-colors duration-200 hover:bg-surface hover:text-ink"
      >
        <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
        Back to outfits
      </Link>
      {/* /outfits/abc never reaches the API. */}
      {id === null ? notFound : <OutfitDetail id={id} />}
    </div>
  );
}

function OutfitDetail({ id }: { id: number }) {
  // Polling keeps the signed cover link fresh (see SIGNED_URL_POLLING)
  const outfitQuery = useGetOutfitQuery(id, SIGNED_URL_POLLING);

  if (outfitQuery.isLoading) return <LoadingState message="Loading outfit..." />;
  if (outfitQuery.isError || !outfitQuery.data) {
    // 404 = doesn't exist or isn't ours. Only a 401 logs out; this just shows a message.
    if (getErrorStatus(outfitQuery.error) === 404) return notFound;
    return <ErrorState message={getErrorMessage(outfitQuery.error)} onRetry={() => void outfitQuery.refetch()} />;
  }
  return <OutfitContent outfit={outfitQuery.data} />;
}

function OutfitContent({ outfit }: { outfit: Outfit }) {
  const navigate = useNavigate();
  // A failure undoes the optimistic heart and shows a toast (store/toastListeners.ts)
  const [toggleFavorite] = useToggleFavoriteMutation();
  const [deleteOutfit, deleteResult] = useDeleteOutfitMutation();
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const confirmDelete = () => {
    deleteOutfit(outfit.id)
      .unwrap()
      .then(() => navigate("/outfits", { replace: true }))
      .catch(() => {}); // the error is shown in the dialog
  };

  return (
    <div className="mt-2 space-y-6 md:space-y-8">
      <section className="rounded-panel border border-border bg-background p-5 shadow-md sm:p-8">
        {isEditingInfo ? (
          <OutfitInfoForm outfit={outfit} onDone={() => setIsEditingInfo(false)} />
        ) : (
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <h1 className="text-3xl font-semibold break-words md:text-4xl">{outfit.name}</h1>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-muted">
                {outfit.occasion && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 font-medium text-accent-strong">
                    <Tag className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    {outfit.occasion}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  Created {formatDate(outfit.createdAt)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  {outfit.items.length} {outfit.items.length === 1 ? "item" : "items"}
                </span>
              </div>
            </div>
            <FavoriteButton
              isFavorite={outfit.isFavorite}
              onToggle={() => void toggleFavorite({ id: outfit.id, isFavorite: !outfit.isFavorite })}
              name={outfit.name}
              className="shrink-0"
            />
          </div>
        )}

        {!isEditingInfo && (
          <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-6">
            <button type="button" onClick={() => setIsEditingInfo(true)} className={BUTTON_SECONDARY}>
              <Pencil className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Edit name & occasion
            </button>
            <Link to={`/outfits/${outfit.id}/edit`} className={BUTTON_SECONDARY}>
              <Shirt className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Edit items
            </Link>
            {/* Outlined danger: deleting is serious, but shouldn't be the loudest button on the page. */}
            <button
              type="button"
              onClick={() => {
                deleteResult.reset();
                setIsDeleteOpen(true);
              }}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-danger/40 px-5 text-sm font-medium text-danger transition-colors duration-200 hover:border-danger hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-50 sm:ml-auto"
            >
              <Trash2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Delete outfit
            </button>
          </div>
        )}
      </section>

      {/* Cover photo and "I wore this today" + history, side by side on larger screens */}
      <div className="grid gap-6 md:grid-cols-2 md:gap-8">
        <OutfitCover outfit={outfit} />
        <WearHistory outfitId={outfit.id} />
      </div>

      {outfit.items.length === 0 ? (
        // Can happen if every item in the outfit was deleted from the wardrobe.
        <EmptyState
          icon={Layers}
          title="This outfit has no items"
          message="Its items were removed from your wardrobe. Add some new ones to bring it back to life."
          action={
            <Link to={`/outfits/${outfit.id}/edit`} className={BUTTON_PRIMARY}>
              <Shirt className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Edit items
            </Link>
          }
        />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-5">
          {outfit.items.map((item) => (
            <li key={item.id} className="overflow-hidden rounded-card border border-border bg-background shadow-md">
              <div className="relative aspect-square bg-surface">
                <ItemImage src={item.imageUrl} alt={item.name} className="size-full object-contain p-4" />
                {!item.imageUrl && (
                  <Link
                    to={`/wardrobe/${item.id}/edit`}
                    aria-label={`Add a photo of ${item.name}`}
                    className="absolute bottom-2 left-2 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-background px-3 text-xs font-medium text-accent-strong shadow-sm ring-1 ring-border transition-colors duration-200 hover:bg-accent-soft"
                  >
                    <Camera className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Needs photo · Add
                  </Link>
                )}
              </div>
              <div className="space-y-2 border-t border-border p-3 md:p-4">
                <p className="truncate text-sm font-medium md:text-base">{item.name}</p>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium tracking-wider text-ink-muted uppercase">{formatEnum(item.category)}</span>
                  <ColorDots colors={item.colors} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={isDeleteOpen}
        title="Delete outfit?"
        message={`"${outfit.name}" will be deleted. The clothes stay in your wardrobe.`}
        confirmLabel="Delete"
        isLoading={deleteResult.isLoading}
        errorMessage={deleteResult.error && getErrorMessage(deleteResult.error)}
        onConfirm={confirmDelete}
        onCancel={() => setIsDeleteOpen(false)}
      />
    </div>
  );
}
