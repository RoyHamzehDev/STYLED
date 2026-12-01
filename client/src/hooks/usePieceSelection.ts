import { useState } from "react";
import { NewItemSchema, type Category, type ItemSuggestion } from "@styled/shared";
import type { Color, OutfitAnalysis, Season, Style } from "../api/types";
import { CONFIDENT_MATCH } from "../utils/format";

/** An unmatched piece the user can add to the wardrobe (an editable copy of the AI suggestion) */
export type NewPiece = {
  include: boolean;
  description: string;
  name: string;
  category: Category;
  colors: Color[];
  styles: Style[];
  seasons: Season[];
  confidence: number;
};

export type PieceErrors = Partial<Record<"name" | "category" | "colors", string>>;

/**
 * The review step after an AI analysis (Daily Look and outfit from photo):
 * - matched wardrobe items as checkboxes, pre-ticked only when confidence >= 0.6
 * - unmatched pieces as editable "add to my wardrobe" cards, checked with the shared
 *   NewItemSchema (the same rules the server applies to `newItems`)
 * Render the component that uses it with key={...} per analysis, so a new analysis starts fresh.
 *
 * @param analysis - the AI's answer
 */
export function usePieceSelection(analysis: OutfitAnalysis) {
  const [checked, setChecked] = useState(
    () => new Set(analysis.matches.filter((m) => m.confidence >= CONFIDENT_MATCH).map((m) => m.item.id)),
  );
  const [pieces, setPieces] = useState<NewPiece[]>(() =>
    analysis.unmatched.map(({ description, suggestion }) => ({ include: true, description, ...suggestion })),
  );

  const toggleMatch = (id: number) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const updatePiece = (index: number, patch: Partial<NewPiece>) =>
    setPieces((prev) => prev.map((piece, i) => (i === index ? { ...piece, ...patch } : piece)));

  // Validate every included piece with the shared schema; keep the first message per field
  const validated = pieces.map((piece) => {
    if (!piece.include) return { errors: {} as PieceErrors, value: null };
    const { name, category, colors, styles, seasons, confidence } = piece;
    const result = NewItemSchema.safeParse({ name, category, colors, styles, seasons, confidence });
    const errors: PieceErrors = {};
    for (const issue of result.error?.issues ?? []) {
      const field = issue.path[0] as keyof PieceErrors;
      if (!errors[field]) errors[field] = issue.message;
    }
    return { errors, value: result.success ? (result.data as ItemSuggestion) : null };
  });

  const selectedMatches = analysis.matches.filter((m) => checked.has(m.item.id));
  const newItems = validated.flatMap((v) => (v.value ? [v.value] : []));
  const includedCount = pieces.filter((p) => p.include).length;
  const total = selectedMatches.length + includedCount;

  return {
    matches: analysis.matches,
    isChecked: (id: number) => checked.has(id),
    toggleMatch,
    pieces,
    updatePiece,
    pieceErrors: validated.map((v) => v.errors),
    /** For the request: the ticked wardrobe items, their AI confidence, and the valid new pieces */
    itemIds: selectedMatches.map((m) => m.item.id),
    confidences: selectedMatches.map((m) => m.confidence),
    newItems,
    total,
    /** 1 to 10 pieces in total and every included new piece valid */
    isValid: total >= 1 && total <= 10 && newItems.length === includedCount,
  };
}

export type PieceSelection = ReturnType<typeof usePieceSelection>;
