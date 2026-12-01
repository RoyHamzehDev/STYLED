import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { User } from "../api/types";
import { getToken } from "../api/token";
import type { RootState } from ".";

type AuthState = {
  /** The JWT. Persisted in localStorage by the listener in store/listeners.ts */
  token: string | null;
  /** The logged-in user, set by login and by GET /api/auth/me */
  user: User | null;
};

// Read localStorage once on startup, so a refresh keeps the user logged in
const initialState: AuthState = { token: getToken(), user: null };

// A slice = one part of the global state + the reducers that change it.
// createSlice generates an action creator for each reducer (authSlice.actions.loggedIn, ...).
// Reducers look like they mutate `state`; Immer turns that into an immutable update.
const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    /** POST /api/auth/login succeeded */
    loggedIn(state, action: PayloadAction<{ token: string; user: User }>) {
      state.token = action.payload.token;
      state.user = action.payload.user;
    },
    /** GET /api/auth/me or PATCH /api/auth/me returned the user */
    userLoaded(state, action: PayloadAction<User>) {
      state.user = action.payload;
    },
    /** Logout button, or any request answered 401 with a token (see baseQuery) */
    logout(state) {
      state.token = null;
      state.user = null;
    },
  },
});

export const { loggedIn, userLoaded, logout } = authSlice.actions;
export default authSlice.reducer;

// Selectors: functions that read a piece of the state. Components use them with useAppSelector.
export const selectToken = (state: RootState) => state.auth.token;
export const selectUser = (state: RootState) => state.auth.user;
