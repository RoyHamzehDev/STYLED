import type { CreateItemDto, ItemFilters, UpdateItemDto } from "@styled/shared";
import { z } from "zod";
import { api, LIST } from "./baseApi";
import { ClothingItemSchema } from "./schemas";
import type { ClothingItem } from "./types";

// REST: /api/items. Items appear inside outfits, Daily Looks and the insights too, so changing
// an item invalidates those tags as well.
export const itemsApi = api.injectEndpoints({
  endpoints: (build) => ({
    // Each filter combination is its own cache entry (RTK Query keys the cache by the argument)
    getItems: build.query<ClothingItem[], ItemFilters>({
      query: (filters) => ({
        url: "/api/items",
        // Only send filters that are set: { category: "TOP", search: undefined } → ?category=TOP
        params: Object.fromEntries(Object.entries(filters).filter(([, value]) => Boolean(value))),
      }),
      transformResponse: (response: { items: ClothingItem[] }) => response.items,
      responseSchema: z.array(ClothingItemSchema),
      providesTags: (items) => [
        ...(items ?? []).map(({ id }) => ({ type: "Items" as const, id })),
        { type: "Items" as const, id: LIST },
      ],
    }),

    getItem: build.query<ClothingItem, number>({
      query: (id) => `/api/items/${id}`,
      transformResponse: (response: { item: ClothingItem }) => response.item,
      responseSchema: ClothingItemSchema,
      providesTags: (_item, _error, id) => [{ type: "Items", id }],
    }),

    createItem: build.mutation<ClothingItem, CreateItemDto>({
      query: (dto) => ({ url: "/api/items", method: "POST", body: dto }),
      transformResponse: (response: { item: ClothingItem }) => response.item,
      responseSchema: ClothingItemSchema,
      invalidatesTags: [{ type: "Items", id: LIST }, "Stats"],
    }),

    updateItem: build.mutation<ClothingItem, { id: number; dto: UpdateItemDto }>({
      query: ({ id, dto }) => ({ url: `/api/items/${id}`, method: "PATCH", body: dto }),
      transformResponse: (response: { item: ClothingItem }) => response.item,
      responseSchema: ClothingItemSchema,
      invalidatesTags: (_item, _error, { id }) => [
        { type: "Items", id },
        { type: "Items", id: LIST },
        "Outfits", // outfits embed their items
        "DailyLooks", // so do Daily Looks
        "Stats",
      ],
    }),

    deleteItem: build.mutation<void, number>({
      query: (id) => ({ url: `/api/items/${id}`, method: "DELETE" }),
      invalidatesTags: (_result, _error, id) => [{ type: "Items", id }, { type: "Items", id: LIST }, "Outfits", "DailyLooks", "Stats"],
    }),
  }),
});

export const { useGetItemsQuery, useGetItemQuery, useCreateItemMutation, useUpdateItemMutation, useDeleteItemMutation } = itemsApi;
