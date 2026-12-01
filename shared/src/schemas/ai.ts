import { z } from "zod";
import { CATEGORIES, COLORS, SEASONS, STYLES } from "./clothing.js";
import { url } from "./text.js";

// ---------------------------------------------------------------------------------------------
// Two kinds of schemas live here:
// 1. STRICT "answer" schemas (Ai...AnswerSchema). They are sent to Claude as the structured-output
//    format, so the API constrains its answer to exactly this JSON shape and these enum values.
//    They must stay plain JSON-Schema-compatible: no .transform(), no .catch().
// 2. LENIENT "parse" schemas. Every answer is validated again with them on our server, because an
//    AI answer is untrusted input: invalid enum values are DROPPED (not fatal), numbers are clamped,
//    strings are trimmed and cut to our limits.
// ---------------------------------------------------------------------------------------------

/** Keeps only the values that belong to `allowed`, without duplicates; anything else becomes []. */
function enumList<const T extends readonly string[]>(allowed: T) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((values) => [...new Set(values.filter((v): v is T[number] => allowed.includes(v as string)))]);
}

/** One allowed value, or null if the value is missing or not allowed. */
function enumOrNull<const T extends readonly string[]>(allowed: T) {
  return z
    .unknown()
    .transform((value) => (allowed.includes(value as string) ? (value as T[number]) : null));
}

/** A 0-1 confidence; missing or invalid becomes 0. */
const Confidence = z
  .number()
  .catch(0)
  .transform((value) => Math.min(1, Math.max(0, value)));

/** A trimmed string cut to `max` characters, without NUL characters; missing becomes "". */
function text(max: number) {
  return z
    .string()
    .catch("")
    .transform((value) => value.replace(/\u0000/g, "").trim().slice(0, max));
}

// ============================ Feature 1: auto-tagging ============================

// POST /api/ai/tag-item
export const TagItemRequestSchema = z.object({
  imageUrl: url("Invalid image URL"),
});

// What Claude must answer (structured output)
export const AiTagAnswerSchema = z.object({
  isClothing: z.boolean().describe("false if the photo does not show a clothing item, shoe or accessory"),
  name: z.string().describe("Short item name, 2 to 4 words, e.g. 'White linen shirt'"),
  category: z.enum(CATEGORIES),
  styles: z.array(z.enum(STYLES)),
  colors: z.array(z.enum(COLORS)).describe("Main visible colors, most dominant first"),
  seasons: z.array(z.enum(SEASONS)),
  confidence: z.number().describe("0 to 1: how sure you are about the category and colors"),
});

// How we read it back. `usable` = something the form can be pre-filled with.
export const TagSuggestionSchema = z
  .object({
    isClothing: z.boolean().catch(false),
    name: text(60),
    category: enumOrNull(CATEGORIES),
    styles: enumList(STYLES),
    colors: enumList(COLORS),
    seasons: enumList(SEASONS),
    confidence: Confidence,
  })
  .transform(({ isClothing, ...suggestion }) => ({
    suggestion,
    usable: isClothing && suggestion.category !== null && suggestion.name.length > 0,
  }));

export type TagItemRequest = z.infer<typeof TagItemRequestSchema>;
export type TagSuggestion = z.output<typeof TagSuggestionSchema>["suggestion"];

// ======================= Feature 2: outfit photo analysis (Daily Looks, outfit from photo) =======================

export const PHOTO_TYPES = ["PERSON_WEARING", "FLAT_LAY", "OTHER"] as const;

// Step (a): what kind of photo is it, and which pieces does it show? Each piece is described as
// a ready-to-create wardrobe item, so an unmatched piece can be added to the wardrobe as is.
export const AiGarmentsAnswerSchema = z.object({
  photoType: z
    .enum(PHOTO_TYPES)
    .describe("PERSON_WEARING: a person wearing clothes; FLAT_LAY: clothing pieces laid out without a person; OTHER: anything else"),
  garments: z.array(
    z.object({
      name: z.string().describe("Short item name, 2 to 4 words, e.g. 'Light blue denim jacket'"),
      category: z.enum(CATEGORIES),
      colors: z.array(z.enum(COLORS)).describe("Main colors of this piece, most dominant first"),
      styles: z.array(z.enum(STYLES)).describe("Only styles that clearly fit, otherwise empty"),
      seasons: z.array(z.enum(SEASONS)).describe("Only if clearly identifiable, otherwise empty"),
      description: z.string().describe("One short sentence: type, color, pattern, notable details"),
      confidence: z.number().describe("0 to 1: how sure you are about the category and colors"),
    })
  ),
});

export const GarmentsSchema = z.object({
  photoType: z.enum(PHOTO_TYPES).catch("OTHER"),
  garments: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((raw) => {
        const garment = z
          .object({
            name: text(60),
            category: enumOrNull(CATEGORIES),
            colors: enumList(COLORS),
            styles: enumList(STYLES),
            seasons: enumList(SEASONS),
            description: text(120),
            confidence: Confidence,
          })
          .safeParse(raw);
        // A piece without a valid category can be neither matched nor created: drop it
        if (!garment.success || !garment.data.category) return [];
        const { name, description } = garment.data;
        return [{ ...garment.data, category: garment.data.category, name: name || description.slice(0, 60) }];
      })
    ),
});

// Step (b): which candidate wardrobe items appear, and which garments of step (a) match none?
export const AiMatchAnswerSchema = z.object({
  matches: z.array(
    z.object({
      itemId: z.number().int().describe("An id from the candidate list"),
      confidence: z.number().describe("0 to 1"),
    })
  ),
  unmatchedGarments: z
    .array(z.number().int())
    .describe("Numbers of the garments from the list that match NO candidate"),
});

export const MatchSchema = z.object({
  matches: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((raw) => {
        const match = z.object({ itemId: z.number().int(), confidence: Confidence }).safeParse(raw);
        return match.success ? [match.data] : [];
      })
    ),
  unmatchedGarments: z
    .array(z.unknown())
    .catch([])
    .transform((list) => [...new Set(list.filter((n): n is number => Number.isInteger(n)))]),
});

export type Garment = z.output<typeof GarmentsSchema>["garments"][number];
export type PhotoType = (typeof PHOTO_TYPES)[number];
