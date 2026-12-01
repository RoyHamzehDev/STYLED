import type { z } from "zod";
import type { COLORS, SEASONS, STYLES } from "@styled/shared";
import type {
  ClothingItemSchema,
  DailyLookSchema,
  InsightsSchema,
  OutfitAnalysisSchema,
  OutfitSchema,
  OutfitWearSchema,
  TagSuggestionSchema,
  UserSchema,
  WardrobeStatsSchema,
} from "./schemas";

// Union types built from the shared enum arrays, e.g. Color = "RED" | "BLUE" | ...
// (@styled/shared only exports Category, so the others are derived here the same way.)
export type Style = (typeof STYLES)[number];
export type Color = (typeof COLORS)[number];
export type Season = (typeof SEASONS)[number];

// Response shapes, inferred from the runtime schemas in schemas.ts (one source of truth).
// Request shapes come from @styled/shared.
export type User = z.infer<typeof UserSchema>;
export type ClothingItem = z.infer<typeof ClothingItemSchema>;
export type Outfit = z.infer<typeof OutfitSchema>;
export type OutfitWear = z.infer<typeof OutfitWearSchema>;
export type WardrobeStats = z.infer<typeof WardrobeStatsSchema>;
export type Insights = z.infer<typeof InsightsSchema>;
export type DailyLook = z.infer<typeof DailyLookSchema>;
export type OutfitAnalysis = z.infer<typeof OutfitAnalysisSchema>;
export type TagSuggestion = z.infer<typeof TagSuggestionSchema>;
