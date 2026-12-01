import { useId } from "react";
import { Check, CircleAlert, PackagePlus, Shirt } from "lucide-react";
import { CATEGORIES, COLORS } from "@styled/shared";
import type { Category } from "@styled/shared";
import type { NewPiece, PieceErrors, PieceSelection } from "../hooks/usePieceSelection";
import { COLOR_SWATCHES } from "../utils/colors";
import { confidenceLabel, CONFIDENT_MATCH, formatEnum } from "../utils/format";
import { ChipSelect } from "./ChipSelect";
import { ItemImage } from "./ItemImage";
import { SelectMenu } from "./SelectMenu";

// The review step after an AI analysis: tick the wardrobe items you're wearing and choose
// which new pieces to add. Shared by the Daily Look and "create outfit from photo" pages.
export function AnalysisReview({ selection }: { selection: PieceSelection }) {
  const { matches, pieces, total } = selection;

  return (
    <div className="space-y-8">
      <section aria-labelledby="matches-heading">
        <h2 id="matches-heading" className="text-xl font-semibold">
          From your wardrobe
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          {matches.length > 0
            ? `Tick what's in the photo. Matches we're less sure about (under ${CONFIDENT_MATCH * 100}%) start unticked.`
            : "We didn't recognise any of your wardrobe items in this photo."}
        </p>
        {matches.length > 0 && (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {matches.map(({ item, confidence }) => (
              <li key={item.id}>
                <MatchOption
                  name={item.name}
                  category={item.category}
                  imageUrl={item.imageUrl}
                  confidence={confidence}
                  checked={selection.isChecked(item.id)}
                  onToggle={() => selection.toggleMatch(item.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {pieces.length > 0 && (
        <section aria-labelledby="pieces-heading">
          <h2 id="pieces-heading" className="text-xl font-semibold">
            New to your wardrobe
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            These weren't in your wardrobe. Ticked pieces are added without a photo; you can add one later.
          </p>
          <ul className="mt-4 space-y-3">
            {pieces.map((piece, index) => (
              <li key={index}>
                <NewPieceCard
                  piece={piece}
                  errors={selection.pieceErrors[index] ?? {}}
                  onChange={(patch) => selection.updatePiece(index, patch)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <p
        role="status"
        className={`flex items-center gap-2 text-sm ${total === 0 || total > 10 ? "text-danger" : "text-ink-muted"}`}
      >
        {(total === 0 || total > 10) && <CircleAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
        {total === 0
          ? "Pick at least one item."
          : total > 10
            ? `An outfit can have at most 10 items (${total} selected).`
            : `${total} ${total === 1 ? "piece" : "pieces"} selected`}
      </p>
    </div>
  );
}

type MatchOptionProps = {
  name: string;
  category: Category;
  imageUrl: string | null;
  confidence: number;
  checked: boolean;
  onToggle: () => void;
};

// A whole card that works as a checkbox (a real <input type="checkbox"> inside a <label>)
function MatchOption({ name, category, imageUrl, confidence, checked, onToggle }: MatchOptionProps) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-3 rounded-card border-2 bg-background p-2.5 pr-4 transition-colors duration-200 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-strong ${
        checked ? "border-accent-strong" : "border-border hover:border-border-strong"
      }`}
    >
      <input type="checkbox" checked={checked} onChange={onToggle} className="sr-only" />
      <div className="size-16 shrink-0 overflow-hidden rounded-control bg-surface ring-1 ring-border">
        <ItemImage src={imageUrl} alt="" compact className="size-full object-contain p-1.5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{name}</p>
        <p className="mt-0.5 text-xs text-ink-muted">
          {formatEnum(category)} · {confidenceLabel(confidence)} ({Math.round(confidence * 100)}%)
        </p>
      </div>
      <span
        aria-hidden="true"
        className={`flex size-6 shrink-0 items-center justify-center rounded-full transition-colors duration-200 ${
          checked ? "bg-accent-strong text-white" : "ring-1 ring-border-strong"
        }`}
      >
        {checked && <Check className="size-3.5" strokeWidth={2.5} />}
      </span>
    </label>
  );
}

type NewPieceCardProps = { piece: NewPiece; errors: PieceErrors; onChange: (patch: Partial<NewPiece>) => void };

function NewPieceCard({ piece, errors, onChange }: NewPieceCardProps) {
  const nameId = useId();
  const nameErrorId = useId();

  return (
    <div className={`rounded-card border bg-background p-4 transition-colors duration-200 ${piece.include ? "border-border shadow-sm" : "border-dashed border-border bg-surface"}`}>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={piece.include}
          onChange={(e) => onChange({ include: e.target.checked })}
          className="mt-0.5 size-5 shrink-0 cursor-pointer accent-accent-strong"
        />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
            <PackagePlus className="size-4 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
            Add to my wardrobe
          </span>
          <span className="mt-0.5 block text-sm text-ink-muted">{piece.description}</span>
        </span>
      </label>

      {piece.include ? (
        <div className="mt-4 space-y-4 border-t border-border pt-4">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <div>
              <label htmlFor={nameId} className="mb-1.5 block text-sm font-medium text-ink">
                Name
              </label>
              <input
                id={nameId}
                value={piece.name}
                onChange={(e) => onChange({ name: e.target.value })}
                aria-invalid={!!errors.name}
                aria-describedby={errors.name ? nameErrorId : undefined}
                className={`min-h-11 w-full rounded-control border bg-background px-4 py-2.5 text-base text-ink shadow-sm transition-colors duration-200 outline-none focus:ring-3 ${
                  errors.name ? "border-danger focus:ring-danger/15" : "border-border hover:border-border-strong focus:border-accent-strong focus:ring-accent/30"
                }`}
              />
              {errors.name && (
                <p id={nameErrorId} className="mt-1.5 flex items-center gap-1.5 text-sm text-danger">
                  <CircleAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  {errors.name}
                </p>
              )}
            </div>
            <div>
              <span className="mb-1.5 block text-sm font-medium text-ink">Category</span>
              <SelectMenu label="Category" value={piece.category} onChange={(value) => onChange({ category: value as Category })} highlighted>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {formatEnum(c)}
                  </option>
                ))}
              </SelectMenu>
            </div>
          </div>
          <ChipSelect
            label="Colors"
            options={COLORS}
            selected={piece.colors}
            onToggle={(color) =>
              onChange({ colors: piece.colors.includes(color) ? piece.colors.filter((c) => c !== color) : [...piece.colors, color] })
            }
            swatches={COLOR_SWATCHES}
            error={errors.colors}
          />
        </div>
      ) : (
        <p className="mt-2 flex items-center gap-1.5 pl-8 text-xs text-ink-muted">
          <Shirt className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          {piece.name} won't be added.
        </p>
      )}
    </div>
  );
}
