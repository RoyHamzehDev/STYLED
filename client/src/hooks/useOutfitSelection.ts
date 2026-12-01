import { useLayoutEffect, useRef } from "react";
import type { Category } from "@styled/shared";
import type { ClothingItem, Outfit } from "../api/types";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import {
  editEnded,
  editStarted,
  itemToggled,
  selectCanSave,
  selectionCleared,
  selectionReplaced,
  selectSelectedCount,
  selectSelectedIds,
  selectSelectedItems,
} from "../store/builderSlice";

export { BUILDER_CATEGORIES } from "../store/builderSlice";

/**
 * The outfit builder's selection, stored in Redux (builderSlice), which also holds the rules
 * (one item per category, dress vs top/bottom, several accessories). The page just calls toggle().
 * - New outfit: works on the cart (saved in localStorage, kept across visits and refreshes).
 * - Editing: works on a temporary copy of the outfit's items; the cart is left alone.
 *
 * @param outfit - the outfit being edited, or undefined for a new outfit; read on mount only
 * @returns the selection (sorted, ids, count, canSave) and the actions to change it
 */
export function useOutfitSelection(outfit?: Outfit) {
  const dispatch = useAppDispatch();
  const selected = useAppSelector(selectSelectedItems);
  const selectedIds = useAppSelector(selectSelectedIds);
  const count = useAppSelector(selectSelectedCount);
  const canSave = useAppSelector(selectCanSave);

  // Editing: switch to the outfit's items before the browser paints (useLayoutEffect), and back
  // to the cart when the builder closes (the cleanup). A new outfit needs nothing: the cart is there.
  const outfitRef = useRef(outfit);
  useLayoutEffect(() => {
    const editing = outfitRef.current;
    if (!editing) return;
    dispatch(editStarted({ outfitId: editing.id, items: editing.items }));
    return () => {
      dispatch(editEnded());
    };
  }, [dispatch]);

  return {
    selected, // sorted in builder order, for the preview column
    selectedIds,
    count,
    canSave,
    isSelected: (id: number) => selectedIds.includes(id),
    hasSelectionIn: (category: Category) => selected.some((item) => item.category === category),
    toggle: (item: ClothingItem) => dispatch(itemToggled(item)),
    replaceAll: (items: ClothingItem[]) => dispatch(selectionReplaced(items)), // Surprise Me
    clear: () => dispatch(selectionCleared()),
  };
}
