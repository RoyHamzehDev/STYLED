import { z } from "zod";
import { CATEGORIES, COLORS, NewItemSchema, SEASONS, STYLES } from "@styled/shared";

// Response schemas: what the server SENDS. (@styled/shared holds the request schemas, what the
// server RECEIVES; these reuse its enums, and its NewItemSchema for AI suggestions, instead of
// repeating them.)
//
// Each endpoint passes its schema to RTK Query as `responseSchema`. If a response doesn't match
// (an API change, a proxy error page, a bug), RTK Query turns it into a normal error (see
// catchSchemaFailure in baseApi.ts) and the page shows its error state instead of crashing on
// e.g. `undefined.map`. The TypeScript types in types.ts are inferred from these schemas.

const isoDate = z.string(); // dates arrive as ISO strings in JSON

export const UserSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string(),
  preferredStyles: z.array(z.enum(STYLES)),
  favoriteColors: z.array(z.enum(COLORS)),
  /** Google profile picture, or null */
  avatarUrl: z.string().nullable(),
  /** A Google account is linked ("Signed in with Google") */
  googleLinked: z.boolean(),
  createdAt: isoDate,
});

export const ClothingItemSchema = z.object({
  id: z.number(),
  name: z.string(),
  category: z.enum(CATEGORIES),
  styles: z.array(z.enum(STYLES)),
  colors: z.array(z.enum(COLORS)),
  seasons: z.array(z.enum(SEASONS)),
  imageUrl: z.string().nullable(), // null = the item still needs a photo
  wearCount: z.number(),
  lastWornAt: isoDate.nullable(),
  createdAt: isoDate,
});

export const OutfitSchema = z.object({
  id: z.number(),
  name: z.string(),
  occasion: z.string().nullable(),
  isFavorite: z.boolean(),
  coverImageUrl: z.string().nullable(), // signed link to the private cover, valid 15 minutes
  createdAt: isoDate,
  items: z.array(ClothingItemSchema),
});

export const OutfitWearSchema = z.object({
  id: z.number(),
  outfitId: z.number(),
  wornOn: z.string(), // YYYY-MM-DD
  note: z.string().nullable(),
  createdAt: isoDate,
  outfit: z.object({ id: z.number(), name: z.string() }).optional(),
});

export const WardrobeStatsSchema = z.object({
  totalItems: z.number(),
  tops: z.number(),
  bottoms: z.number(),
  dresses: z.number(),
  outerwear: z.number(),
  footwear: z.number(),
  accessories: z.number(),
  other: z.number(),
  totalOutfits: z.number(),
  favoriteOutfits: z.number(),
  totalWears: z.number(),
  itemsWithoutPhoto: z.number(),
});

export const InsightsSchema = z.object({
  wardrobeStats: WardrobeStatsSchema,
  unwornItems: z.array(ClothingItemSchema),
  wearHistory: z.array(OutfitWearSchema),
});

export const DailyLookSchema = z.object({
  id: z.number(),
  caption: z.string().nullable(),
  postedOn: z.string(), // YYYY-MM-DD
  imageUrl: z.string(), // signed link to the private selfie, valid 15 minutes
  createdAt: isoDate,
  outfit: z.object({ id: z.number(), name: z.string() }),
  wear: z.object({ id: z.number(), wornOn: z.string() }),
  items: z.array(z.object({ confidence: z.number(), item: ClothingItemSchema })),
});

// AI analysis: each unmatched piece carries a suggestion that is sent back unchanged as a
// `newItems` entry, so its name/category/colors are checked with the server's own rules for
// newItems (shared NewItemSchema). The other fields are always present in a response, so they
// are listed without NewItemSchema's request defaults.
const ItemSuggestionSchema = NewItemSchema.pick({ name: true, category: true, colors: true }).extend({
  styles: z.array(z.enum(STYLES)),
  seasons: z.array(z.enum(SEASONS)),
  confidence: z.number().min(0).max(1),
});

export const OutfitAnalysisSchema = z.object({
  matches: z.array(z.object({ item: ClothingItemSchema, confidence: z.number() })),
  unmatched: z.array(
    z.object({ category: z.enum(CATEGORIES), description: z.string(), suggestion: ItemSuggestionSchema }),
  ),
});

export const TagSuggestionSchema = z.object({
  name: z.string(),
  category: z.enum(CATEGORIES).nullable(),
  styles: z.array(z.enum(STYLES)),
  colors: z.array(z.enum(COLORS)),
  seasons: z.array(z.enum(SEASONS)),
  confidence: z.number(),
});
