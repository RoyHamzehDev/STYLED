import { z } from "zod";
import { SEASONS } from "./clothing.js";
import { text } from "./text.js";
import { checkPieces, ItemIdsField, NewItemsField } from "./new-item.js";

const ItemIdsSchema = z
  .array(z.number().int().positive())
  .min(1, "Pick at least one item")
  .max(10, "An outfit can have at most 10 items")
  .transform((ids) => [...new Set(ids)]);

export const CreateOutfitSchema = z.object({
  name: text().trim().min(1, "Name is required").max(60),
  occasion: text().trim().max(60).optional(),
  itemIds: ItemIdsSchema,
});

// POST /api/outfits/from-photo (multipart: photo + these fields). Same name/occasion rules as
// CreateOutfitSchema; the pieces are existing items and/or new photo-less items.
export const CreateOutfitFromPhotoSchema = z
  .object({
    name: CreateOutfitSchema.shape.name,
    // A multipart form sends "" for an empty field: treat it as "no occasion"
    occasion: CreateOutfitSchema.shape.occasion.transform((occasion) => occasion || undefined),
    itemIds: ItemIdsField,
    newItems: NewItemsField,
  })
  .superRefine(checkPieces);

export const UpdateOutfitSchema = z.object({
  name: text().trim().min(1, "Name is required").max(60).optional(),
  occasion: text().trim().max(60).nullable().optional(),
  itemIds: ItemIdsSchema.optional(),
  isFavorite: z.boolean().optional(),
});

export const SurpriseQuerySchema = z.object({
  season: z.enum(SEASONS).optional(),
});

export type CreateOutfitDto = z.infer<typeof CreateOutfitSchema>;
export type CreateOutfitFromPhotoDto = z.output<typeof CreateOutfitFromPhotoSchema>;
export type UpdateOutfitDto = z.infer<typeof UpdateOutfitSchema>;
export type SurpriseQueryDto = z.infer<typeof SurpriseQuerySchema>;