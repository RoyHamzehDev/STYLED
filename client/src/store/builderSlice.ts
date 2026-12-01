import { createSelector, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { CreateOutfitSchema, type Category } from "@styled/shared";
import { itemsApi } from "../api/itemsApi";
import { outfitsApi } from "../api/outfitsApi";
import type { ClothingItem } from "../api/types";
import { logout } from "./authSlice";
import { loadDraft } from "./builderStorage";
import type { RootState } from ".";

// Builder rows, top to bottom. Also the order of the preview. ("OTHER" isn't part of the builder.)
export const BUILDER_CATEGORIES = ["OUTERWEAR", "TOP", "DRESS", "BOTTOM", "FOOTWEAR", "ACCESSORIES"] as const satisfies readonly Category[];

// Position of a category in the builder (OTHER, which isn't a row, sorts last).
function categoryRank(category: Category): number {
  const index = (BUILDER_CATEGORIES as readonly Category[]).indexOf(category);
  return index === -1 ? BUILDER_CATEGORIES.length : index;
}

/**
 * The selection rules: which categories a newly selected item removes from the selection.
 * One item per category, a dress replaces top + bottom (and the other way round), any number
 * of accessories.
 */
function conflictsWith(category: Category): Category[] {
  switch (category) {
    case "ACCESSORIES":
      return [];
    case "DRESS":
      return ["DRESS", "TOP", "BOTTOM"];
    case "TOP":
    case "BOTTOM":
      return [category, "DRESS"];
    default:
      return [category];
  }
}

/**
 * Works like a shopping cart:
 * - `draft` is the new outfit being built ("the cart"). It is saved to localStorage, so it
 *   survives a refresh, and it is emptied once the outfit is saved ("checkout").
 * - `edit` is a separate, temporary selection while editing an existing outfit, so editing
 *   never overwrites the cart. It is not saved.
 */
type BuilderState = {
  draft: ClothingItem[];
  edit: { outfitId: number; selected: ClothingItem[] } | null;
};

// Read the saved cart once on startup (like the token in authSlice)
const initialState: BuilderState = { draft: loadDraft(), edit: null };

/** The selection the builder is working on right now: the outfit being edited, else the cart */
function active(state: BuilderState): ClothingItem[] {
  return state.edit ? state.edit.selected : state.draft;
}
function setActive(state: BuilderState, items: ClothingItem[]) {
  if (state.edit) state.edit.selected = items;
  else state.draft = items;
}

const builderSlice = createSlice({
  name: "builder",
  initialState,
  reducers: {
    /** /outfits/:id/edit opened: work on a copy of that outfit's items, the cart stays as it is */
    editStarted(state, action: PayloadAction<{ outfitId: number; items: ClothingItem[] }>) {
      state.edit = { outfitId: action.payload.outfitId, selected: action.payload.items };
    },
    /** The edit builder closed: back to the cart */
    editEnded(state) {
      state.edit = null;
    },
    /** Click on an item: deselect it, or select it and remove whatever it conflicts with */
    itemToggled(state, action: PayloadAction<ClothingItem>) {
      const item = action.payload;
      const selected = active(state);
      if (selected.some((i) => i.id === item.id)) {
        setActive(state, selected.filter((i) => i.id !== item.id));
        return;
      }
      const removed = conflictsWith(item.category);
      setActive(state, [...selected.filter((i) => !removed.includes(i.category)), item]);
    },
    /** Surprise Me: replace everything with the suggested items */
    selectionReplaced(state, action: PayloadAction<ClothingItem[]>) {
      setActive(state, action.payload);
    },
    selectionCleared(state) {
      setActive(state, []);
    },
  },
  // extraReducers: this slice also reacts to actions it doesn't own (auth and RTK Query actions)
  extraReducers: (builder) => {
    builder
      // Another user's items must not survive a logout (the listener then removes the saved cart)
      .addCase(logout, () => ({ draft: [], edit: null }))
      // "Checkout": the new outfit was saved, so the cart starts empty again
      .addMatcher(outfitsApi.endpoints.createOutfit.matchFulfilled, (state) => {
        state.draft = [];
      })
      // A deleted item leaves the cart (otherwise saving would fail with a 400)
      .addMatcher(itemsApi.endpoints.deleteItem.matchFulfilled, (state, action) => {
        state.draft = state.draft.filter((item) => item.id !== action.meta.arg.originalArgs);
      })
      // The saved cart can be days old: whenever the whole wardrobe is loaded (no filters),
      // replace each cart item with its current version and drop the ones that no longer exist
      .addMatcher(itemsApi.endpoints.getItems.matchFulfilled, (state, action) => {
        const filters = action.meta.arg.originalArgs;
        if (Object.values(filters).some(Boolean) || state.draft.length === 0) return;
        const current = new Map(action.payload.map((item) => [item.id, item]));
        state.draft = state.draft.flatMap((item) => current.get(item.id) ?? []);
      });
  },
});

export const { editStarted, editEnded, itemToggled, selectionReplaced, selectionCleared } = builderSlice.actions;
export default builderSlice.reducer;

// Selectors. Plain ones just read the state; createSelector ones are memoized: the result is
// only recomputed when their input changes, so components using them don't re-render for nothing.
export const selectDraft = (state: RootState) => state.builder.draft;
const selectActive = (state: RootState) => active(state.builder);

/** The active selection sorted in builder order (preview column) */
export const selectSelectedItems = createSelector([selectActive], (selected) =>
  [...selected].sort((a, b) => categoryRank(a.category) - categoryRank(b.category)),
);
export const selectSelectedIds = createSelector([selectActive], (selected) => selected.map((item) => item.id));
export const selectSelectedCount = (state: RootState) => selectActive(state).length;
/** The nav badge: how many items are in the cart, even while an outfit is being edited */
export const selectDraftCount = (state: RootState) => state.builder.draft.length;
/** Same rule the server applies (1 to 10 items), taken from the shared CreateOutfitSchema */
export const selectCanSave = createSelector(
  [selectSelectedIds],
  (ids) => CreateOutfitSchema.shape.itemIds.safeParse(ids).success,
);
