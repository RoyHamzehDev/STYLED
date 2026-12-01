# Redux Toolkit walkthrough (frontend)

This document explains how the React client manages state with Redux Toolkit (RTK) and RTK Query, and how it handles errors with error boundaries. It ends with why we chose Redux over TanStack Query + Context.

Every example is real code from `client/src/`. The sections follow the order you meet the pieces in a running app:

1. The store
2. Slices, actions and reducers
3. Dispatch and selectors
4. Middleware: listeners for side effects
5. The outfit builder cart (a slice with persistence)
6. RTK Query: endpoints, tags and invalidation
7. Optimistic updates
8. The base query: REST + GraphQL in one place
9. Error handling: the base query, toasts and error boundaries
10. Why Redux Toolkit instead of TanStack Query + Context

---

## 1. The store

The store is **one object that holds the whole app state**. It is created once, in [store/index.ts](../client/src/store/index.ts):

```ts
export const store = configureStore({
  reducer: {
    auth: authReducer,       // token + logged-in user
    builder: builderReducer, // the outfit builder's selection (the cart)
    ui: uiReducer,           // toasts + offline flag
    [api.reducerPath]: api.reducer, // every server response cached by RTK Query
  },
  middleware: (getDefault) => getDefault().prepend(listenerMiddleware.middleware).concat(api.middleware),
});
setupListeners(store.dispatch);
```

- **`configureStore`** combines the reducers. Each key of `reducer` becomes a key of the state, so the state looks like `{ auth, builder, ui, api }`. It also turns on the Redux DevTools and, in development, checks that nobody mutates the state by mistake.
- **Middleware** sits between `dispatch` and the reducers:
  - `api.middleware` runs the requests, the cache lifetimes and tag invalidation.
  - `listenerMiddleware` runs side effects, such as saving the token and showing toasts.
- **`setupListeners`** connects RTK Query to the browser's `online` and `focus` events, so `refetchOnReconnect` works.

[main.tsx](../client/src/main.tsx) makes the store available to every component with `<Provider store={store}>`.

Two types are derived from the store: `RootState` (the shape of the state) and `AppDispatch`. [store/hooks.ts](../client/src/store/hooks.ts) uses them to make typed hooks:

```ts
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
```

Components always use these, so `useAppSelector((state) => state.auth.user)` gets autocomplete and type checks.

## 2. Slices, actions and reducers

- An **action** is a plain object that describes *what happened*. For example:

  ```ts
  { type: "auth/loggedIn", payload: { token, user } }
  ```

- A **reducer** is a pure function `(state, action) => newState`. It computes the next state and does nothing else: no API calls and no localStorage.
- A **slice** is one part of the state (`auth`, `builder` or `ui`) together with its reducers. `createSlice` writes the action creators for you.

[store/authSlice.ts](../client/src/store/authSlice.ts):

```ts
const initialState: AuthState = { token: getToken(), user: null }; // read localStorage once on startup

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    loggedIn(state, action: PayloadAction<{ token: string; user: User }>) {
      state.token = action.payload.token;
      state.user = action.payload.user;
    },
    userLoaded(state, action: PayloadAction<User>) { state.user = action.payload; },
    logout(state) { state.token = null; state.user = null; },
  },
});
export const { loggedIn, userLoaded, logout } = authSlice.actions;
```

- `authSlice.actions.loggedIn(...)` is an **action creator**. It returns the action object, with `type` set to `"auth/loggedIn"`.
- Reducers look like they change `state`. RTK uses **Immer**, which records those changes and builds a new, immutable state object, so the old state is never modified. This matters later: because every change makes a new object, a plain `!==` comparison is enough to tell whether something changed.
- **`prepare`** lets an action creator build its own payload. [uiSlice.ts](../client/src/store/uiSlice.ts) uses it so callers can write `toastShown("success", "Item saved")`; `prepare` adds a unique id with `nanoid()`, which reducers can't do because they must be pure.
- **`extraReducers`** let a slice react to actions it doesn't own. `builderSlice` empties the cart on `logout` and reacts to RTK Query's own actions (section 5).

## 3. Dispatch and selectors

- **`dispatch(action)`** is the only way to change the state. The store passes the action to every reducer, and each slice handles the actions it knows.
- A **selector** is a function that reads a piece of state: `(state: RootState) => value`. Components read state with `useAppSelector(selector)`, and they re-render only when that value changes.

[Layout.tsx](../client/src/components/Layout.tsx) reads the user and the cart size:

```ts
const user = useAppSelector(selectUser);             // authSlice
const draftCount = useAppSelector(selectDraftCount); // builderSlice, the nav badge
```

[useOutfitSelection.ts](../client/src/hooks/useOutfitSelection.ts) dispatches when an item is clicked:

```ts
toggle: (item: ClothingItem) => dispatch(itemToggled(item)),
```

**Memoized selectors (`createSelector`).** A selector that builds a new array, such as a sorted copy, would return a new reference every time. The component would then re-render on every store update, even unrelated ones. `createSelector` caches the result and recomputes only when its inputs change:

```ts
export const selectSelectedItems = createSelector([selectActive], (selected) =>
  [...selected].sort((a, b) => categoryRank(a.category) - categoryRank(b.category)),
);
```

## 4. Middleware: listeners for side effects

Reducers must be pure. Things that must happen *when* an action is dispatched, such as writing to localStorage, resetting the cache or showing a toast, live in the **listener middleware** ([store/listeners.ts](../client/src/store/listeners.ts)):

```ts
listenerMiddleware.startListening({
  actionCreator: loggedIn,
  effect: (action) => setToken(action.payload.token), // keep the token across reloads
});

listenerMiddleware.startListening({
  actionCreator: logout,
  effect: async (_action, listenerApi) => {
    clearToken();
    await listenerApi.delay(0); // let the request that got the 401 finish first
    listenerApi.dispatch(api.util.resetApiState()); // forget the previous user's cached data
  },
});
```

[store/toastListeners.ts](../client/src/store/toastListeners.ts) is a table of rules: *when this RTK Query action happens, show this toast*. For example:

```ts
{ match: outfitsApi.endpoints.createOutfit.matchFulfilled, kind: "success", message: "Outfit saved" },
{ match: outfitsApi.endpoints.toggleFavorite.matchRejected, kind: "error", message: "Couldn't update the favorite..." },
```

`matchFulfilled` and `matchRejected` are **matchers** that RTK Query generates for every endpoint. Pages never have to remember to show a toast.

## 5. The outfit builder cart (a slice with persistence)

[store/builderSlice.ts](../client/src/store/builderSlice.ts) treats the outfit builder like a shopping cart. The pieces are covered below in order.

### State

```ts
type BuilderState = {
  draft: ClothingItem[];                                         // the cart: the new outfit being built
  edit: { outfitId: number; selected: ClothingItem[] } | null; // a temporary copy while editing an outfit
};
const initialState: BuilderState = { draft: loadDraft(), edit: null };
```

- **`draft` is the cart.** It is saved to localStorage, so it survives a refresh and stays the same when you leave the builder and come back.
- **`edit` is separate.** Editing an existing outfit (`/outfits/:id/edit`) works on its own copy, so it never overwrites the cart. When the edit page closes, the builder goes back to the cart.

### Reducers

- `itemToggled` holds the outfit rules: one item per category, a dress replaces a top and a bottom, and any number of accessories are allowed.
- `selectionReplaced` (Surprise Me), `selectionCleared`, `editStarted` and `editEnded`.

All of them work on the **active** selection: the edit copy while editing, otherwise the cart.

### `extraReducers`: the cart reacts to RTK Query actions

```ts
builder
  .addCase(logout, () => ({ draft: [], edit: null }))   // another user's items must not survive a logout
  .addMatcher(outfitsApi.endpoints.createOutfit.matchFulfilled, (state) => {
    state.draft = [];                                    // "checkout": the outfit was saved
  })
  .addMatcher(itemsApi.endpoints.deleteItem.matchFulfilled, (state, action) => {
    state.draft = state.draft.filter((item) => item.id !== action.meta.arg.originalArgs);
  })
  .addMatcher(itemsApi.endpoints.getItems.matchFulfilled, (state, action) => {
    // the saved cart can be days old: refresh each item, drop the ones that no longer exist
  });
```

This keeps the cart correct without any component code:
- Saving an outfit empties the cart.
- Deleting an item removes it from the cart.
- Loading the whole wardrobe refreshes the saved copies, for example a renamed item.

### Persistence

localStorage is a side effect, so the reducers don't touch it:

1. **Reading:** `loadDraft()` in [store/builderStorage.ts](../client/src/store/builderStorage.ts) runs once to build the initial state. It checks the stored JSON with the Zod `ClothingItemSchema`, so old or corrupted data gives an empty cart instead of crashing the app on startup.
2. **Writing:** one listener saves the cart whenever it changes, whichever action changed it:

```ts
listenerMiddleware.startListening({
  predicate: (_action, currentState, previousState) =>
    (currentState as RootState).builder.draft !== (previousState as RootState).builder.draft,
  effect: (_action, listenerApi) => saveDraft((listenerApi.getState() as RootState).builder.draft),
});
```

Because updates are immutable, `!==` is enough to detect a change. The same listener covers clicks, Surprise Me, saving the outfit, deleting an item and logout (an empty cart removes the key).

### Selectors

```ts
export const selectSelectedItems = createSelector(...);                         // sorted, for the preview
export const selectSelectedCount = (state: RootState) => selectActive(state).length;
export const selectDraftCount   = (state: RootState) => state.builder.draft.length; // nav badge
export const selectCanSave = createSelector([selectSelectedIds],
  (ids) => CreateOutfitSchema.shape.itemIds.safeParse(ids).success);           // 1 to 10 items
```

`selectCanSave` reuses the shared `CreateOutfitSchema` rule, so the Save button and the server agree on what a valid outfit is, and the rule isn't written twice.

### The edit lifecycle

[useOutfitSelection.ts](../client/src/hooks/useOutfitSelection.ts) handles the switch:

```ts
useLayoutEffect(() => {
  const editing = outfitRef.current;
  if (!editing) return; // new outfit: the cart is already there
  dispatch(editStarted({ outfitId: editing.id, items: editing.items }));
  return () => { dispatch(editEnded()); }; // leaving the edit page: back to the cart
}, [dispatch]);
```

`useLayoutEffect` runs before the browser paints, so the cart never flashes on the edit page.

### The badge

The "Create Outfit" nav link in [Layout.tsx](../client/src/components/Layout.tsx) shows `selectDraftCount` as a small tan badge. Screen readers hear "3 items selected" through an `sr-only` text.

## 6. RTK Query: endpoints, tags and invalidation

RTK Query is the data-fetching part of Redux Toolkit. Server data does not go into hand-written slices. It lives in the `api` slice as a **cache**, keyed by endpoint plus argument, and RTK Query manages it.

### One API, endpoints injected per feature

[api/baseApi.ts](../client/src/api/baseApi.ts) creates a single `api`:

```ts
export const api = createApi({
  reducerPath: "api",
  baseQuery,
  tagTypes: ["Items", "Outfits", "Wears", "DailyLooks", "Stats"],
  refetchOnMountOrArgChange: 30, // data older than 30 s is refreshed when a page opens
  refetchOnReconnect: true,
  endpoints: () => ({}),
});
```

Each feature adds its endpoints with `api.injectEndpoints`: `authApi`, `itemsApi`, `outfitsApi`, `wearsApi`, `insightsApi`, `dailyLooksApi`, `aiApi` and `uploadsApi`. That keeps the files small while sharing one cache, so a mutation in one file can refresh a query in another.

### Endpoints

- A **query** reads data and is cached.
- A **mutation** changes data and is not cached.

From [api/itemsApi.ts](../client/src/api/itemsApi.ts):

```ts
getItems: build.query<ClothingItem[], ItemFilters>({
  query: (filters) => ({ url: "/api/items", params: /* only the filters that are set */ }),
  transformResponse: (response: { items: ClothingItem[] }) => response.items,
  responseSchema: z.array(ClothingItemSchema), // the response is validated with Zod
  providesTags: (items) => [
    ...(items ?? []).map(({ id }) => ({ type: "Items" as const, id })),
    { type: "Items" as const, id: LIST },
  ],
}),
```

RTK Query generates hooks: `useGetItemsQuery(filters)` returns `{ data, isLoading, isError, error, refetch }`, which is how every page shows its loading, error and empty states. `useCreateItemMutation()` returns `[trigger, result]`.

`responseSchema` checks every server response at runtime. A response that doesn't match becomes a normal error ("Unexpected response...") instead of malformed data that would crash a component.

### Tags and invalidation

Tags describe *what is in a cached response*:
- A query **provides** tags. For example, the item list provides one `{ type: "Items", id }` per item plus `{ type: "Items", id: "LIST" }`.
- A mutation **invalidates** tags.
- RTK Query then refetches every *mounted* query that provides an invalidated tag. Cached queries that aren't on screen are marked stale and refetched when they are next used.

```ts
updateItem: build.mutation<ClothingItem, { id: number; dto: UpdateItemDto }>({
  invalidatesTags: (_item, _error, { id }) => [
    { type: "Items", id },     // that item's page
    { type: "Items", id: LIST }, // the wardrobe list
    "Outfits",                 // outfits embed their items
    "DailyLooks",              // so do Daily Looks
    "Stats",                   // insights
  ],
}),
```

[wearsApi.ts](../client/src/api/wearsApi.ts) shows a business rule reaching the cache. Logging a wear runs a database trigger that updates the items' wear counts, so `logWear` invalidates `["Wears", "Items", "Stats", "Outfits"]`. Click "I wore this today" and the wear list, the item counts and Insights all refresh, and no page code mentions the others.

## 7. Optimistic updates

The favourite heart should react instantly, not after a network round trip. `toggleFavorite` in [api/outfitsApi.ts](../client/src/api/outfitsApi.ts) works like this:

```ts
async onQueryStarted({ id, isFavorite }, { dispatch, queryFulfilled }) {
  // 1. write the new value into the cache right away
  const listPatch = dispatch(outfitsApi.util.updateQueryData("getOutfits", undefined, (outfits) => {
    const outfit = outfits.find((o) => o.id === id);
    if (outfit) outfit.isFavorite = isFavorite;
  }));
  const outfitPatch = dispatch(outfitsApi.util.updateQueryData("getOutfit", id, (outfit) => {
    outfit.isFavorite = isFavorite;
  }));
  try {
    await queryFulfilled;      // 2. wait for the server
  } catch {
    listPatch.undo();          // 3. it failed: put the old value back
    outfitPatch.undo();
  }
},
```

- `onQueryStarted` runs as soon as the mutation is dispatched.
- `updateQueryData` edits the cached data with Immer, so you write it as a mutation, and it returns a patch that can be undone.
- If the request fails, the heart flips back, and the toast table says "Couldn't update the favorite. Please try again."

`updateOutfit` uses a related technique, a **pessimistic update**: once the server answers, `upsertQueryData("getOutfit", id, data)` puts the answer straight into the cache, so the page doesn't wait for a refetch.

## 8. The base query: REST + GraphQL in one place

Every request goes through one **base query**, [api/baseQuery.ts](../client/src/api/baseQuery.ts). It accepts two kinds of arguments:

| Argument | Example | Sent with |
| --- | --- | --- |
| REST | `"/api/items"` or `{ url, method, body }` | `fetchBaseQuery` |
| GraphQL | `gql("query { ... }", variables)` → `{ graphql, variables }` | `POST /graphql` |

```ts
const http = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_URL,
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as RootState).auth.token; // the token comes from the Redux store
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return headers;
  },
});
```

A GraphQL endpoint, from [wearsApi.ts](../client/src/api/wearsApi.ts):

```ts
getOutfitWears: build.query<OutfitWear[], number>({
  query: (outfitId) => gql(`query OutfitWears($id: Int!) { outfit(id: $id) { wears { ${WEAR_FIELDS} } } }`, { id: outfitId }),
  transformResponse: (data: { outfit: { wears: OutfitWear[] } }) => data.outfit.wears,
  providesTags: ["Wears"],
}),
```

GraphQL usually answers **200** even when something failed, and puts the problem in `errors[]`. The GraphQL handler reads the body and converts `errors[0].extensions.code` into the HTTP status the same problem has in REST:

```ts
const GRAPHQL_STATUS = {
  UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404,
  BAD_USER_INPUT: 400, GRAPHQL_VALIDATION_FAILED: 400, GRAPHQL_PARSE_FAILED: 400,
}; // anything else → 500
```

Both handlers return the same `ApiError` shape (`{ status, message, errors?, retryAfter? }`), defined in [api/errors.ts](../client/src/api/errors.ts). Components and the rules in the next section never need to know whether an endpoint is REST or GraphQL. Tags work across both: the GraphQL `logWear` invalidates the REST `getItems`.

The base query is wrapped in `retry`. **Queries only** are retried up to 2 times, and only on network or server errors. A 4xx won't fix itself, and retrying a mutation could, for example, post something twice.

## 9. Error handling: the base query, toasts and error boundaries

Errors are handled in three layers, from the network up to rendering.

### Layer 1: central rules in the base query

These rules live in `baseQueryWithAuth`, so they hold for every request:

| Status | What happens |
| --- | --- |
| 0 (offline or server down) | `connectionChanged({ reachable: false })` shows the offline banner until a request succeeds again |
| 401 with a token | `logout()` plus the toast "Your session has expired"; `ProtectedRoute` then redirects to /login. A 401 without a token, such as a wrong password, stays a normal form error. |
| 429 | Toast and message "Too many AI requests, try again in N minutes", from the `Retry-After` header |
| 503 | "AI features are not available right now" |

### Layer 2: per-page errors

A page receives `{ status, message }` and decides what to show:
- **400:** messages appear under the matching form fields (`applyFieldErrors` in [utils/formErrors.ts](../client/src/utils/formErrors.ts)).
- **404:** a "not found" state.
- **409:** a friendly explanation, such as "already posted a look today".
- Anything else shows an `ErrorState` with a Retry button.

### Layer 3: error boundaries

These catch **rendering crashes**: a bug, or data the code didn't expect. Without one, a single throwing component unmounts the whole app and leaves a white page. [components/ErrorBoundary.tsx](../client/src/components/ErrorBoundary.tsx):

```ts
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; } // switch to the fallback
  componentDidCatch(error: Error, info: ErrorInfo) {                   // log it, with the component stack
    console.error(`[ErrorBoundary: ${this.props.name}]`, error, info.componentStack);
  }
  reset = () => this.setState({ error: null });                        // the Retry button
  render() {
    if (this.state.error) return this.props.fallback({ error: this.state.error, reset: this.reset });
    return this.props.children;
  }
}
```

- **It has to be a class.** React only provides `getDerivedStateFromError` and `componentDidCatch` to class components.
- **There are two levels:**
  1. A **global** boundary in [main.tsx](../client/src/main.tsx) around the whole app. It shows `AppErrorFallback`.
  2. **One per route**, in [Layout.tsx](../client/src/components/Layout.tsx):

     ```tsx
     <ErrorBoundary key={pathname} name={`route ${pathname}`} fallback={(props) => <RouteErrorFallback {...props} />}>
       <Suspense fallback={<LoadingState />}><Outlet /></Suspense>
     </ErrorBoundary>
     ```

     A crashing page is replaced by a fallback while the nav keeps working. `key={pathname}` gives every page a fresh boundary, so navigating away recovers automatically. It also catches a lazy page whose code failed to download (for example, offline).
- **What boundaries don't catch:** errors in event handlers and async code, such as RTK Query requests. Those are handled by layers 1 and 2.
- **Testing it:** in development only, `?crash=page` or `?crash=layout` throws on purpose (`DevCrash`, guarded by `import.meta.env.DEV`, so it is removed from production builds).

## 10. Why Redux Toolkit instead of TanStack Query + Context

The client used to have TanStack Query for server data, an `AuthContext` for the user, and component state for the builder. We replaced it with Redux Toolkit for these reasons:

1. **One store and one mental model.** Server data (the RTK Query cache) and client state (auth, the cart, toasts, the offline flag) live in the same store and change the same way: dispatch an action, a reducer computes the new state, and selectors read it. With TanStack Query + Context, there are two systems with different rules.
2. **Cross-cutting reactions without coupling.** Because everything is an action, the pieces react to each other without importing each other:
   - The base query dispatches `logout()` on a 401. The auth slice clears the user, the builder slice empties the cart, and listeners clear the token and reset the cache.
   - `createOutfit.matchFulfilled` empties the cart and shows "Outfit saved".

   With Context, each of these needs a callback passed through providers, or code in the component that made the request.
3. **Context re-renders every consumer.** When a Context value changes, every component using it re-renders. `useAppSelector` re-renders a component only when *its* selected value changes, and `createSelector` keeps derived values such as the sorted selection stable.
4. **Side effects have a home.** The listener middleware keeps localStorage, toasts and cache resets out of components and out of reducers. Reducers stay pure and testable: the cart tests dispatch actions to a real store and check the state.
5. **The caching features TanStack Query gave us are still here.** RTK Query has caching, tags and invalidation, optimistic updates with undo, polling (the signed images refresh every 10 minutes), refetch on reconnect, retry, and response validation.
6. **Debugging.** The Redux DevTools show every action, request and state change in order, with time travel. That is useful to understand a bug and to demo the app.
7. **It is a course requirement.** CSIS 279 asks for Redux Toolkit for state management.

The trade-off is some extra setup: a store, slices, typed hooks and the base query. For a project this size, with auth, a persistent cart, toasts, an offline banner and both REST and GraphQL, one predictable store is worth that setup.
