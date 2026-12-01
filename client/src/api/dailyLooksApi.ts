import type { ItemSuggestion } from "@styled/shared";
import { gql } from "./baseQuery";
import { z } from "zod";
import { api, LIST } from "./baseApi";
import { DailyLookSchema } from "./schemas";
import { LOOK_FIELDS } from "./graphqlFields";
import type { DailyLook } from "./types";

export type CreateLookArgs = {
  photo: File;
  itemIds: number[];
  confidences: number[]; // same order as itemIds
  newItems: ItemSuggestion[];
  caption?: string;
  wornOn?: string; // YYYY-MM-DD, default today
};

// The REST answer to posting a look also says which items were created without a photo
const CreatedLookSchema = DailyLookSchema.extend({ outfitReused: z.boolean(), newItemIds: z.array(z.number()) });
export type CreatedLook = z.infer<typeof CreatedLookSchema>;

// Daily Looks: posting sends a file, so it is REST; reading, editing and deleting are GraphQL.
export const dailyLooksApi = api.injectEndpoints({
  endpoints: (build) => ({
    getMyLooks: build.query<DailyLook[], { limit: number }>({
      query: ({ limit }) => gql(`query MyLooks($limit: Int) { myDailyLooks(limit: $limit) { ${LOOK_FIELDS} } }`, { limit }),
      transformResponse: (data: { myDailyLooks: DailyLook[] }) => data.myDailyLooks,
      responseSchema: z.array(DailyLookSchema),
      providesTags: (looks) => [
        ...(looks ?? []).map(({ id }) => ({ type: "DailyLooks" as const, id })),
        { type: "DailyLooks" as const, id: LIST },
      ],
    }),

    getLook: build.query<DailyLook, number>({
      query: (id) => gql(`query Look($id: Int!) { dailyLook(id: $id) { ${LOOK_FIELDS} } }`, { id }),
      transformResponse: (data: { dailyLook: DailyLook }) => data.dailyLook,
      responseSchema: DailyLookSchema,
      providesTags: (_look, _error, id) => [{ type: "DailyLooks", id }],
    }),

    // POST /api/ai/daily-look (multipart). Also logs a wear and may create items and an outfit.
    createLook: build.mutation<CreatedLook, CreateLookArgs>({
      query: ({ photo, itemIds, confidences, newItems, caption, wornOn }) => {
        const body = new FormData();
        body.append("photo", photo);
        body.append("itemIds", JSON.stringify(itemIds));
        body.append("confidences", JSON.stringify(confidences));
        body.append("newItems", JSON.stringify(newItems));
        if (caption) body.append("caption", caption);
        if (wornOn) body.append("wornOn", wornOn);
        return { url: "/api/ai/daily-look", method: "POST", body };
      },
      transformResponse: (response: { look: CreatedLook }) => response.look,
      responseSchema: CreatedLookSchema,
      invalidatesTags: [{ type: "DailyLooks", id: LIST }, "Wears", "Items", "Outfits", "Stats"],
    }),

    updateLookCaption: build.mutation<DailyLook, { id: number; caption: string | null }>({
      query: (variables) =>
        gql(
          `mutation Caption($id: Int!, $caption: String) { updateDailyLook(id: $id, caption: $caption) { ${LOOK_FIELDS} } }`,
          variables,
        ),
      transformResponse: (data: { updateDailyLook: DailyLook }) => data.updateDailyLook,
      responseSchema: DailyLookSchema,
      invalidatesTags: (_look, _error, { id }) => [{ type: "DailyLooks", id }, { type: "DailyLooks", id: LIST }],
    }),

    // Also deletes its photo and the wear it logged (so wear counts change)
    deleteLook: build.mutation<boolean, number>({
      query: (id) => gql(`mutation DeleteLook($id: Int!) { deleteDailyLook(id: $id) }`, { id }),
      transformResponse: (data: { deleteDailyLook: boolean }) => data.deleteDailyLook,
      responseSchema: z.boolean(),
      invalidatesTags: (_result, _error, id) => [
        { type: "DailyLooks", id },
        { type: "DailyLooks", id: LIST },
        "Wears",
        "Items",
        "Outfits",
        "Stats",
      ],
    }),
  }),
});

export const {
  useGetMyLooksQuery,
  useGetLookQuery,
  useCreateLookMutation,
  useUpdateLookCaptionMutation,
  useDeleteLookMutation,
} = dailyLooksApi;
