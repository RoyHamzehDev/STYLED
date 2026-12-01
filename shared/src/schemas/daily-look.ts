import { z } from "zod";
import { checkPieces, ItemIdsField, jsonField, NewItemsField } from "./new-item.js";
import { text } from "./text.js";
import { IsoDate } from "./wear.js";

const Caption = text()
  .trim()
  .max(300, "Caption must be at most 300 characters")
  .nullish()
  .transform((caption) => caption || null);

// POST /api/ai/daily-look (multipart: photo + these fields)
export const CreateDailyLookSchema = z
  .object({
    itemIds: ItemIdsField,
    // Optional, same order as itemIds: the AI confidence of each match. Items the user added by hand get 1.
    confidences: z.preprocess(jsonField, z.array(z.number().min(0).max(1)).optional()),
    // Optional: pieces that are not in the wardrobe yet (the analysis' unmatched suggestions);
    // they are created without a photo in the same transaction as the look
    newItems: NewItemsField,
    caption: Caption,
    wornOn: IsoDate.nullish(),
  })
  .superRefine((value, ctx) => {
    checkPieces(value, ctx);
    if (value.confidences && value.confidences.length !== value.itemIds.length) {
      ctx.addIssue({ code: "custom", path: ["confidences"], message: "confidences must have one value per item" });
    }
  });

// GraphQL: myDailyLooks(limit)
export const MyDailyLooksSchema = z.object({
  limit: z
    .number()
    .int()
    .min(1, "Limit must be at least 1")
    .max(100, "Limit must be at most 100")
    .nullish()
    .transform((limit) => limit ?? 20),
});

// GraphQL: updateDailyLook(id, caption). caption null or "" clears it.
export const UpdateDailyLookSchema = z.object({
  id: z.number().int().positive("Must be a positive id"),
  caption: Caption,
});

export type CreateDailyLookDto = z.output<typeof CreateDailyLookSchema>;
export type MyDailyLooksDto = z.output<typeof MyDailyLooksSchema>;
export type UpdateDailyLookDto = z.output<typeof UpdateDailyLookSchema>;
