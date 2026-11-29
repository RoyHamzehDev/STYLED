import { z } from "zod";
import { IsoDate } from "./wear.js";

// Multipart form fields always arrive as strings, so arrays are sent as JSON ("[12, 5]")
function jsonField(value: unknown) {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value; // left as a string: the array check below then reports a clear error
  }
}

const Caption = z
  .string()
  .trim()
  .max(300, "Caption must be at most 300 characters")
  .nullish()
  .transform((caption) => caption || null);

// POST /api/ai/daily-look (multipart: photo + these fields)
export const CreateDailyLookSchema = z
  .object({
    itemIds: z.preprocess(
      jsonField,
      z
        .array(z.number().int().positive(), "itemIds must be a JSON array of item ids")
        .min(1, "Pick at least one item")
        .max(10, "An outfit can have at most 10 items")
    ),
    // Optional, same order as itemIds: the AI confidence of each match. Items the user added by hand get 1.
    confidences: z.preprocess(jsonField, z.array(z.number().min(0).max(1)).optional()),
    caption: Caption,
    wornOn: IsoDate.nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.confidences && value.confidences.length !== value.itemIds.length) {
      ctx.addIssue({ code: "custom", path: ["confidences"], message: "confidences must have one value per item" });
    }
    if (new Set(value.itemIds).size !== value.itemIds.length) {
      ctx.addIssue({ code: "custom", path: ["itemIds"], message: "Each item can only be added once" });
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
