import { gql } from "./baseQuery";
import { api } from "./baseApi";
import { InsightsSchema } from "./schemas";
import { ITEM_FIELDS, WEAR_FIELDS } from "./graphqlFields";
import type { Insights } from "./types";

// GraphQL: three root fields in ONE request (a REST client would need three calls).
const INSIGHTS_QUERY = `query Insights($limit: Int) {
  wardrobeStats {
    totalItems tops bottoms dresses outerwear footwear accessories other
    totalOutfits favoriteOutfits totalWears itemsWithoutPhoto
  }
  unwornItems { ${ITEM_FIELDS} }
  wearHistory(limit: $limit) { ${WEAR_FIELDS} outfit { id name } }
}`;

export const insightsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getInsights: build.query<Insights, { recentWears: number }>({
      query: ({ recentWears }) => gql(INSIGHTS_QUERY, { limit: recentWears }),
      responseSchema: InsightsSchema,
      // Item changes invalidate "Stats" too, so the unworn list stays right
      providesTags: ["Stats", "Wears"],
    }),
  }),
});

export const { useGetInsightsQuery } = insightsApi;
