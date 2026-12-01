import type { UnknownAction } from "@reduxjs/toolkit";
import { authApi } from "../api/authApi";
import { dailyLooksApi } from "../api/dailyLooksApi";
import { itemsApi } from "../api/itemsApi";
import { outfitsApi } from "../api/outfitsApi";
import { wearsApi } from "../api/wearsApi";
import { listenerMiddleware } from "./listeners";
import { toastShown, type ToastKind } from "./uiSlice";

type ToastRule = { match: (action: UnknownAction) => boolean; kind: ToastKind; message: string };

// Every success/failure toast of the app in one table. A listener watches the RTK Query
// actions: when a mutation's "fulfilled" (or "rejected") action matches a rule, the toast is
// dispatched. Pages don't need to remember to show them.
// Failures are only listed for actions that have no error message of their own on the page
// (forms show their errors inline; 401/429/503/offline are handled in the base query).
const RULES: ToastRule[] = [
  { match: authApi.endpoints.register.matchFulfilled, kind: "success", message: "Account created. Welcome to STYLED!" },
  { match: itemsApi.endpoints.createItem.matchFulfilled, kind: "success", message: "Item added to your wardrobe" },
  { match: itemsApi.endpoints.updateItem.matchFulfilled, kind: "success", message: "Item updated" },
  { match: itemsApi.endpoints.deleteItem.matchFulfilled, kind: "success", message: "Item deleted" },
  { match: outfitsApi.endpoints.createOutfit.matchFulfilled, kind: "success", message: "Outfit saved" },
  { match: outfitsApi.endpoints.updateOutfit.matchFulfilled, kind: "success", message: "Outfit updated" },
  { match: outfitsApi.endpoints.deleteOutfit.matchFulfilled, kind: "success", message: "Outfit deleted" },
  { match: outfitsApi.endpoints.createOutfitFromPhoto.matchFulfilled, kind: "success", message: "Outfit created from your photo" },
  { match: outfitsApi.endpoints.setOutfitCover.matchFulfilled, kind: "success", message: "Cover photo updated" },
  { match: wearsApi.endpoints.logWear.matchFulfilled, kind: "success", message: "Wear logged" },
  { match: wearsApi.endpoints.removeWear.matchFulfilled, kind: "success", message: "Wear removed" },
  { match: dailyLooksApi.endpoints.createLook.matchFulfilled, kind: "success", message: "Daily Look posted" },
  { match: dailyLooksApi.endpoints.updateLookCaption.matchFulfilled, kind: "success", message: "Caption saved" },
  { match: dailyLooksApi.endpoints.deleteLook.matchFulfilled, kind: "success", message: "Daily Look deleted" },
  // The heart flips back on failure (optimistic update undone); the toast says why
  { match: outfitsApi.endpoints.toggleFavorite.matchRejected, kind: "error", message: "Couldn't update the favorite. Please try again." },
  { match: wearsApi.endpoints.removeWear.matchRejected, kind: "error", message: "Couldn't remove that wear. Please try again." },
];

for (const rule of RULES) {
  listenerMiddleware.startListening({
    predicate: (action) => rule.match(action),
    effect: (_action, listenerApi) => {
      listenerApi.dispatch(toastShown(rule.kind, rule.message));
    },
  });
}
