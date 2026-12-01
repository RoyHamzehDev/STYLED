import { z } from "zod";
import { CreateItemSchema, SEASONS, STYLES } from "./clothing.js";

// Shared by the two multipart endpoints that receive a photo plus a list of pieces:
// POST /api/ai/daily-look and POST /api/outfits/from-photo.

/** Multipart form fields always arrive as strings, so arrays are sent as JSON ("[12, 5]"). */
export function jsonField(value: unknown) {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value; // left as a string: the array check then reports a clear error
  }
}

/**
 * A wardrobe item to create WITHOUT a photo (imageUrl null = "needs photo"), usually the AI's
 * suggestion for a piece that was not in the wardrobe yet. Same rules as CreateItemSchema
 * (name, category, at least one color); styles and seasons may be left out.
 * `confidence` is how sure the AI was (1 = added by the user).
 */
export const NewItemSchema = CreateItemSchema.omit({ imageUrl: true }).extend({
  styles: z.array(z.enum(STYLES)).default([]),
  seasons: z.array(z.enum(SEASONS)).default([]),
  confidence: z.number().min(0).max(1).default(1),
});

/** itemIds field: existing wardrobe items (may be empty when newItems are sent) */
export const ItemIdsField = z.preprocess(
  jsonField,
  z.array(z.number().int().positive(), "itemIds must be a JSON array of item ids").default([])
);

/** newItems field: pieces to create without a photo */
export const NewItemsField = z.preprocess(
  jsonField,
  z.array(NewItemSchema, "newItems must be a JSON array of items").default([])
);

/**
 * Rules over both lists together (used in superRefine): 1 to 10 pieces in total (the database
 * trigger allows at most 10 items per outfit) and no item id twice.
 */
export function checkPieces(value: { itemIds: number[]; newItems: unknown[] }, ctx: z.RefinementCtx) {
  const total = value.itemIds.length + value.newItems.length;
  if (total === 0) {
    ctx.addIssue({ code: "custom", path: ["itemIds"], message: "Pick at least one item" });
  }
  if (total > 10) {
    ctx.addIssue({ code: "custom", path: ["itemIds"], message: "An outfit can have at most 10 items" });
  }
  if (new Set(value.itemIds).size !== value.itemIds.length) {
    ctx.addIssue({ code: "custom", path: ["itemIds"], message: "Each item can only be added once" });
  }
}

export type NewItemDto = z.output<typeof NewItemSchema>;
/** What the AI suggests for an unmatched piece: send it back unchanged in `newItems` */
export type ItemSuggestion = NewItemDto;
