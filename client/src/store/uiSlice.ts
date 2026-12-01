import { createSlice, nanoid, type PayloadAction } from "@reduxjs/toolkit";
import type { RootState } from ".";

export type ToastKind = "success" | "error" | "info";
export type Toast = { id: string; kind: ToastKind; message: string };

const MAX_TOASTS = 4;

type UiState = {
  toasts: Toast[];
  /** The last request could not reach the server (offline, server down): shows the offline banner */
  serverUnreachable: boolean;
};

const initialState: UiState = { toasts: [], serverUnreachable: false };

const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    /**
     * Adds a toast to the queue. `prepare` builds the payload (with a unique id) so callers
     * just write dispatch(toastShown("success", "Item saved")).
     */
    toastShown: {
      reducer(state, action: PayloadAction<Toast>) {
        // The same message twice in a row (e.g. several failed requests) is shown once
        if (state.toasts.some((t) => t.message === action.payload.message)) return;
        state.toasts.push(action.payload);
        if (state.toasts.length > MAX_TOASTS) state.toasts.shift();
      },
      prepare(kind: ToastKind, message: string) {
        return { payload: { id: nanoid(), kind, message } };
      },
    },
    toastDismissed(state, action: PayloadAction<string>) {
      state.toasts = state.toasts.filter((toast) => toast.id !== action.payload);
    },
    /** Set by the base query: true after a network failure, false after the next success */
    connectionChanged(state, action: PayloadAction<{ reachable: boolean }>) {
      state.serverUnreachable = !action.payload.reachable;
    },
  },
});

export const { toastShown, toastDismissed, connectionChanged } = uiSlice.actions;
export default uiSlice.reducer;

export const selectToasts = (state: RootState) => state.ui.toasts;
export const selectServerUnreachable = (state: RootState) => state.ui.serverUnreachable;
