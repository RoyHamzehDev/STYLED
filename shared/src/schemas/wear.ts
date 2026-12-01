import { z } from "zod";
import { text } from "./text.js";

// Argument schemas for the GraphQL API. GraphQL already checks the TYPES (Int, String, Boolean);
// these check the RULES (positive ids, real dates, length limits) and normalise values (trim).

const Id = z.number().int().positive("Must be a positive id");

// "2026-11-29": the right shape AND a real calendar day (rejects 2026-02-30)
export const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, "Not a real date");

// outfit(id), removeWear(id)
export const ByIdSchema = z.object({ id: Id });

// outfits(favoritesOnly)
export const OutfitsFilterSchema = z.object({
  favoritesOnly: z.boolean().nullish(),
});

// setFavorite(outfitId, isFavorite)
export const SetFavoriteSchema = z.object({
  outfitId: Id,
  isFavorite: z.boolean(),
});

// logWear(outfitId, wornOn, note). wornOn left out = the database's CURRENT_DATE (today, UTC).
// "Not in the future" is checked by the database (OutfitWear_wornOn_not_future), which knows today's date.
export const LogWearSchema = z.object({
  outfitId: Id,
  wornOn: IsoDate.nullish(),
  note: text()
    .trim()
    .max(200, "Note must be at most 200 characters")
    .nullish()
    .transform((note) => note || null), // "" and "   " are stored as no note
});

// wearHistory(limit)
export const WearHistorySchema = z.object({
  limit: z
    .number()
    .int()
    .min(1, "Limit must be at least 1")
    .max(100, "Limit must be at most 100")
    .nullish()
    .transform((limit) => limit ?? 20),
});

export type ByIdDto = z.infer<typeof ByIdSchema>;
export type OutfitsFilterDto = z.infer<typeof OutfitsFilterSchema>;
export type SetFavoriteDto = z.infer<typeof SetFavoriteSchema>;
export type LogWearDto = z.output<typeof LogWearSchema>;
export type WearHistoryDto = z.output<typeof WearHistorySchema>;
