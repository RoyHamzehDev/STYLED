import { createApi } from "@reduxjs/toolkit/query/react";
import { baseQuery } from "./baseQuery";
import { UNEXPECTED_RESPONSE_MESSAGE, type ApiError } from "./errors";

/**
 * The single RTK Query API slice. It starts with no endpoints: each feature file
 * (authApi, itemsApi, outfitsApi, ...) adds its own with `api.injectEndpoints`.
 *
 * Tags describe WHAT a cached response contains. A query "provides" tags, a mutation
 * "invalidates" tags, and RTK Query refetches every cached query whose tags were invalidated.
 */
export const api = createApi({
  reducerPath: "api",
  baseQuery,
  tagTypes: ["Items", "Outfits", "Wears", "DailyLooks", "Stats"],
  // A cached response older than 30 s is refetched in the background when a page using it mounts
  // (the cached data shows meanwhile), so returning to a page shows fresh data.
  refetchOnMountOrArgChange: 30,
  // Back online → refetch what is on screen (needs setupListeners, see store/index.ts)
  refetchOnReconnect: true,
  // An endpoint's `responseSchema` (api/schemas.ts) didn't match the response: log the details
  // for developers, and give the component a normal error instead of malformed data
  onSchemaFailure: (error, info) => {
    console.error(`[api] Unexpected response from "${info.endpoint}"`, error.issues, error.value);
  },
  catchSchemaFailure: (): ApiError => ({ status: 500, message: UNEXPECTED_RESPONSE_MESSAGE }),
  endpoints: () => ({}),
});

/**
 * Options for queries whose data contains SIGNED image links (Daily Look selfies, outfit
 * covers), which expire after 15 minutes. Refetching every 10 minutes while the tab is focused
 * keeps the images loading on a page that stays open.
 */
export const SIGNED_URL_POLLING = { pollingInterval: 10 * 60_000, skipPollingIfUnfocused: true };

/** The tag that stands for "the whole list" of a type, e.g. { type: "Items", id: "LIST" } */
export const LIST = "LIST";
