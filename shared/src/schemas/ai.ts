import { z } from "zod";
import { CATEGORIES, COLORS, SEASONS, STYLES } from "./clothing.js";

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

/** A trimmed string cut to `max` characters; missing becomes "". */
function text(max: number) {
  return z
    .string()
    .catch("")
    .transform((value) => value.trim().slice(0, max));
}

// ============================ Feature 1: auto-tagging ============================

// POST /api/ai/tag-item
export const TagItemRequestSchema = z.object({
  imageUrl: z.url("Invalid image URL"),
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

// ============================ Feature 2: Daily Look analysis ============================

// Step (a): what is the person wearing?
export const AiGarmentsAnswerSchema = z.object({
  hasPerson: z.boolean().describe("true only if a person wearing clothes is visible"),
  garments: z.array(
    z.object({
      category: z.enum(CATEGORIES),
      colors: z.array(z.enum(COLORS)).describe("Main colors of this garment"),
      description: z.string().describe("Short description, e.g. 'light blue denim jacket'"),
    })
  ),
});

export const GarmentsSchema = z.object({
  hasPerson: z.boolean().catch(false),
  garments: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((raw) => {
        const garment = z
          .object({ category: enumOrNull(CATEGORIES), colors: enumList(COLORS), description: text(120) })
          .safeParse(raw);
        // A garment without a valid category cannot be matched against the wardrobe: drop it
        return garment.success && garment.data.category ? [{ ...garment.data, category: garment.data.category }] : [];
      })
    ),
});

// Step (b): which candidate wardrobe items are worn?
export const AiMatchAnswerSchema = z.object({
  matches: z.array(
    z.object({
      itemId: z.number().int().describe("An id from the candidate list"),
      confidence: z.number().describe("0 to 1"),
    })
  ),
  unmatched: z
    .array(
      z.object({
        category: z.enum(CATEGORIES),
        description: z.string(),
      })
    )
    .describe("Garments worn in the photo that are NOT among the candidates"),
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
  unmatched: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((raw) => {
        const garment = z.object({ category: enumOrNull(CATEGORIES), description: text(120) }).safeParse(raw);
        return garment.success && garment.data.category ? [{ ...garment.data, category: garment.data.category }] : [];
      })
    ),
});

export type Garment = z.output<typeof GarmentsSchema>["garments"][number];
export type UnmatchedGarment = z.output<typeof MatchSchema>["unmatched"][number];
