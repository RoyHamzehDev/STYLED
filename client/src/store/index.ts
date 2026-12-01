import { configureStore } from "@reduxjs/toolkit";
import { setupListeners } from "@reduxjs/toolkit/query/react";
import { api } from "../api/baseApi";
import authReducer from "./authSlice";
import builderReducer from "./builderSlice";
import { listenerMiddleware } from "./listeners";
import "./toastListeners"; // registers the success/failure toasts on the listener middleware
import uiReducer from "./uiSlice";

// The store: ONE object holding the whole app state. Each key is managed by one reducer:
//   auth    → token + user                   (authSlice)
//   builder → the outfit builder's selection (builderSlice)
//   ui      → toasts + offline flag          (uiSlice)
//   api     → every server response cached by RTK Query
export const store = configureStore({
  reducer: {
    auth: authReducer,
    builder: builderReducer,
    ui: uiReducer,
    [api.reducerPath]: api.reducer,
  },
  // RTK Query's middleware runs the requests, caching and tag invalidation;
  // the listener middleware runs side effects such as saving the token and showing toasts
  middleware: (getDefault) => getDefault().prepend(listenerMiddleware.middleware).concat(api.middleware),
});

// Lets RTK Query hear the browser's "online" event, so refetchOnReconnect works
setupListeners(store.dispatch);

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
