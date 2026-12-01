import type { CreateOutfitDto, ItemSuggestion, SurpriseQueryDto, UpdateOutfitDto } from "@styled/shared";
import { z } from "zod";
import { api, LIST } from "./baseApi";
import { ClothingItemSchema, OutfitSchema } from "./schemas";
import type { ClothingItem, Outfit } from "./types";

export type FromPhotoArgs = {
  photo: File;
  name: string;
  occasion?: string;
  itemIds: number[];
  newItems: ItemSuggestion[];
};

// REST: /api/outfits
export const outfitsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getOutfits: build.query<Outfit[], void>({
      query: () => "/api/outfits",
      transformResponse: (response: { outfits: Outfit[] }) => response.outfits,
      responseSchema: z.array(OutfitSchema),
      providesTags: (outfits) => [
        ...(outfits ?? []).map(({ id }) => ({ type: "Outfits" as const, id })),
        { type: "Outfits" as const, id: LIST },
      ],
    }),

    getOutfit: build.query<Outfit, number>({
      query: (id) => `/api/outfits/${id}`,
      transformResponse: (response: { outfit: Outfit }) => response.outfit,
      responseSchema: OutfitSchema,
      providesTags: (_outfit, _error, id) => [{ type: "Outfits", id }],
    }),

    createOutfit: build.mutation<Outfit, CreateOutfitDto>({
      query: (dto) => ({ url: "/api/outfits", method: "POST", body: dto }),
      transformResponse: (response: { outfit: Outfit }) => response.outfit,
      responseSchema: OutfitSchema,
      invalidatesTags: [{ type: "Outfits", id: LIST }, "Stats"],
    }),

    updateOutfit: build.mutation<Outfit, { id: number; dto: UpdateOutfitDto }>({
      query: ({ id, dto }) => ({ url: `/api/outfits/${id}`, method: "PATCH", body: dto }),
      transformResponse: (response: { outfit: Outfit }) => response.outfit,
      responseSchema: OutfitSchema,
      // Put the server's answer straight into the cached outfit, so the page updates instantly;
      // the invalidated tags then refetch the rest in the background
      async onQueryStarted({ id }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(outfitsApi.util.upsertQueryData("getOutfit", id, data));
        } catch {
          // shown by the form
        }
      },
      invalidatesTags: (_outfit, _error, { id }) => [{ type: "Outfits", id }, { type: "Outfits", id: LIST }, "Stats"],
    }),

    /**
     * Optimistic update: the heart changes instantly, before the server answers.
     * 1. onQueryStarted: write the new value into the cached list and the cached outfit
     *    (updateQueryData returns a "patch" that remembers how to undo the change).
     * 2. If the request fails, patch.undo() puts the old value back.
     * 3. Either way the invalidated tags refetch, so the cache matches the server.
     */
    toggleFavorite: build.mutation<Outfit, { id: number; isFavorite: boolean }>({
      query: ({ id, isFavorite }) => ({ url: `/api/outfits/${id}`, method: "PATCH", body: { isFavorite } }),
      transformResponse: (response: { outfit: Outfit }) => response.outfit,
      responseSchema: OutfitSchema,
      async onQueryStarted({ id, isFavorite }, { dispatch, queryFulfilled }) {
        const listPatch = dispatch(
          outfitsApi.util.updateQueryData("getOutfits", undefined, (outfits) => {
            const outfit = outfits.find((o) => o.id === id);
            if (outfit) outfit.isFavorite = isFavorite;
          }),
        );
        const outfitPatch = dispatch(
          outfitsApi.util.updateQueryData("getOutfit", id, (outfit) => {
            outfit.isFavorite = isFavorite;
          }),
        );
        try {
          await queryFulfilled;
        } catch {
          listPatch.undo();
          outfitPatch.undo();
        }
      },
      invalidatesTags: (_outfit, _error, { id }) => [{ type: "Outfits", id }, { type: "Outfits", id: LIST }, "Stats"],
    }),

    deleteOutfit: build.mutation<void, number>({
      query: (id) => ({ url: `/api/outfits/${id}`, method: "DELETE" }),
      // Its wears and Daily Looks are deleted too, which changes the items' wear counts
      invalidatesTags: (_result, _error, id) => [
        { type: "Outfits", id },
        { type: "Outfits", id: LIST },
        "Wears",
        "DailyLooks",
        "Items",
        "Stats",
      ],
    }),

    // Surprise Me is a GET, but a mutation: it runs only when the button is clicked, and every
    // click must return a new random suggestion instead of a cached one.
    getSurprise: build.mutation<ClothingItem[], SurpriseQueryDto>({
      query: ({ season }) => ({ url: "/api/outfits/surprise", method: "GET", params: season ? { season } : undefined }),
      transformResponse: (response: { items: ClothingItem[] }) => response.items,
      responseSchema: z.array(ClothingItemSchema),
    }),

    // POST /api/outfits/from-photo (multipart). No AI call: the pieces were confirmed by the user.
    createOutfitFromPhoto: build.mutation<{ outfit: Outfit; newItemIds: number[] }, FromPhotoArgs>({
      query: ({ photo, name, occasion, itemIds, newItems }) => {
        const body = new FormData();
        body.append("photo", photo);
        body.append("name", name);
        if (occasion) body.append("occasion", occasion);
        body.append("itemIds", JSON.stringify(itemIds));
        body.append("newItems", JSON.stringify(newItems));
        return { url: "/api/outfits/from-photo", method: "POST", body };
      },
      responseSchema: z.object({ outfit: OutfitSchema, newItemIds: z.array(z.number()) }),
      invalidatesTags: [{ type: "Outfits", id: LIST }, { type: "Items", id: LIST }, "Stats"],
    }),

    // PUT /api/outfits/:id/cover (multipart "photo"): set or replace the private cover
    setOutfitCover: build.mutation<Outfit, { id: number; photo: File }>({
      query: ({ id, photo }) => {
        const body = new FormData();
        body.append("photo", photo);
        return { url: `/api/outfits/${id}/cover`, method: "PUT", body };
      },
      transformResponse: (response: { outfit: Outfit }) => response.outfit,
      responseSchema: OutfitSchema,
      invalidatesTags: (_outfit, _error, { id }) => [{ type: "Outfits", id }, { type: "Outfits", id: LIST }],
    }),
  }),
});

export const {
  useGetOutfitsQuery,
  useGetOutfitQuery,
  useCreateOutfitMutation,
  useUpdateOutfitMutation,
  useToggleFavoriteMutation,
  useDeleteOutfitMutation,
  useGetSurpriseMutation,
  useCreateOutfitFromPhotoMutation,
  useSetOutfitCoverMutation,
} = outfitsApi;
