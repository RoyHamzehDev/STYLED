import { gql } from "./baseQuery";
import { z } from "zod";
import { api } from "./baseApi";
import { OutfitWearSchema } from "./schemas";
import { WEAR_FIELDS } from "./graphqlFields";
import type { OutfitWear } from "./types";

// GraphQL: wear tracking ("I wore this"). Logging or removing a wear changes the items'
// wearCount/lastWornAt (database trigger), the stats and the outfit's wear list.
export const wearsApi = api.injectEndpoints({
  endpoints: (build) => ({
    // One outfit's wears, newest first
    getOutfitWears: build.query<OutfitWear[], number>({
      query: (outfitId) => gql(`query OutfitWears($id: Int!) { outfit(id: $id) { wears { ${WEAR_FIELDS} } } }`, { id: outfitId }),
      transformResponse: (data: { outfit: { wears: OutfitWear[] } }) => data.outfit.wears,
      responseSchema: z.array(OutfitWearSchema),
      providesTags: ["Wears"],
    }),

    logWear: build.mutation<OutfitWear, { outfitId: number; wornOn?: string; note?: string }>({
      query: (variables) =>
        gql(
          `mutation LogWear($outfitId: Int!, $wornOn: String, $note: String) {
            logWear(outfitId: $outfitId, wornOn: $wornOn, note: $note) { ${WEAR_FIELDS} }
          }`,
          variables,
        ),
      transformResponse: (data: { logWear: OutfitWear }) => data.logWear,
      responseSchema: OutfitWearSchema,
      invalidatesTags: ["Wears", "Items", "Stats", "Outfits"],
    }),

    removeWear: build.mutation<OutfitWear, number>({
      query: (id) => gql(`mutation RemoveWear($id: Int!) { removeWear(id: $id) { ${WEAR_FIELDS} } }`, { id }),
      transformResponse: (data: { removeWear: OutfitWear }) => data.removeWear,
      responseSchema: OutfitWearSchema,
      // A wear logged by a Daily Look takes the look with it
      invalidatesTags: ["Wears", "Items", "Stats", "Outfits", "DailyLooks"],
    }),
  }),
});

export const { useGetOutfitWearsQuery, useLogWearMutation, useRemoveWearMutation } = wearsApi;
