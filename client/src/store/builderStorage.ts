import { z } from "zod";
import { ClothingItemSchema } from "../api/schemas";
import type { ClothingItem } from "../api/types";

// The outfit builder's draft ("the cart") lives in localStorage so a refresh keeps it.
// Only the store reads it (initial state) and only a listener writes it (store/listeners.ts):
// reducers stay pure.
const DRAFT_KEY = "styled_outfit_draft";
const DraftSchema = z.array(ClothingItemSchema).max(10);

/**
 * Reads the saved draft. Anything unreadable (old format, edited by hand, private mode
 * without storage) gives an empty draft instead of crashing the app on startup.
 *
 * @returns the saved items, or [] when there is nothing valid saved
 */
export function loadDraft(): ClothingItem[] {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return [];
    const parsed = DraftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/**
 * Saves the draft; an empty draft removes the key.
 *
 * @param items - the draft's items
 */
export function saveDraft(items: ClothingItem[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(DRAFT_KEY);
    else localStorage.setItem(DRAFT_KEY, JSON.stringify(items));
  } catch {
    // Storage full or blocked: the draft still works for this session, it just won't survive a refresh
  }
}
