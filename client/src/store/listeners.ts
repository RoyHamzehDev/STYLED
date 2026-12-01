import { createListenerMiddleware } from "@reduxjs/toolkit";
import { api } from "../api/baseApi";
import { clearToken, setToken } from "../api/token";
import { disableGoogleAutoSelect } from "../utils/googleIdentity";
import { loggedIn, logout } from "./authSlice";
import { saveDraft } from "./builderStorage";
import type { RootState } from ".";

// Reducers must be pure (no localStorage, no API calls). Side effects that should happen
// WHEN an action is dispatched live here, in the listener middleware.
export const listenerMiddleware = createListenerMiddleware();

// Keep the token across page reloads
listenerMiddleware.startListening({
  actionCreator: loggedIn,
  effect: (action) => setToken(action.payload.token),
});

// Forget the token and every cached response that belonged to this user
listenerMiddleware.startListening({
  actionCreator: logout,
  effect: async (_action, listenerApi) => {
    clearToken();
    disableGoogleAutoSelect(); // Google's advice for "Sign in with Google" on logout
    // A 401 dispatches logout from inside a running request. Wait one tick so that request
    // finishes with its own 401 error first; resetting now would abort it instead.
    await listenerApi.delay(0);
    listenerApi.dispatch(api.util.resetApiState());
  },
});

// Save the outfit builder's cart whenever it changes, whatever action changed it (a click, Surprise
// Me, saving the outfit, deleting an item, logout). Comparing the previous and the new state means
// one listener covers them all; thanks to immutable updates a plain !== is enough.
listenerMiddleware.startListening({
  predicate: (_action, currentState, previousState) =>
    (currentState as RootState).builder.draft !== (previousState as RootState).builder.draft,
  effect: (_action, listenerApi) => saveDraft((listenerApi.getState() as RootState).builder.draft),
});
