import { fetchBaseQuery, retry, type BaseQueryFn, type FetchArgs, type FetchBaseQueryError } from "@reduxjs/toolkit/query/react";
import { logout } from "../store/authSlice";
import { connectionChanged, toastShown } from "../store/uiSlice";
import type { RootState } from "../store";
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_RESPONSE_MESSAGE, type ApiError, type FieldError } from "./errors";

// RTK Query sends every request through ONE "base query". Ours accepts two kinds of arguments:
//   - REST:    "/api/items" or { url, method, body }       → fetchBaseQuery
//   - GraphQL: { graphql: "query { ... }", variables }      → POST /graphql
// and always returns either { data } or { error: ApiError }, so components handle REST and
// GraphQL errors the same way.

export type GraphqlArgs = { graphql: string; variables?: Record<string, unknown> };
export type ApiArgs = string | FetchArgs | GraphqlArgs;

/** Builds the argument for a GraphQL endpoint: `query: () => gql(QUERY, { id })` */
export function gql(query: string, variables?: Record<string, unknown>): GraphqlArgs {
  return { graphql: query, variables };
}

function isGraphql(args: ApiArgs): args is GraphqlArgs {
  return typeof args === "object" && "graphql" in args;
}

// The HTTP layer: base URL, JSON, and the Bearer token read from the Redux store.
// (fetchBaseQuery leaves the Content-Type alone for FormData, so the browser adds the multipart boundary.)
const http = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_URL,
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as RootState).auth.token;
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return headers;
  },
});

// Narrow an unknown JSON body to the parts of our error format we use
function readErrorBody(data: unknown): { message?: string; errors?: FieldError[] } {
  if (typeof data !== "object" || data === null) return {};
  const { message, errors } = data as { message?: unknown; errors?: unknown };
  const fieldErrors = Array.isArray(errors)
    ? errors.filter(
        (e): e is FieldError => typeof e === "object" && e !== null && typeof e.field === "string" && typeof e.message === "string",
      )
    : undefined;
  return { message: typeof message === "string" ? message : undefined, errors: fieldErrors };
}

/** fetchBaseQuery's error → ApiError (same messages as the old fetch wrapper) */
function toApiError(error: FetchBaseQueryError, response?: Response): ApiError {
  if (typeof error.status === "number") {
    const { message, errors } = readErrorBody(error.data);
    const retryAfter = Number(response?.headers.get("Retry-After"));
    return {
      status: error.status,
      message: message ?? errors?.[0]?.message ?? `Request failed (${error.status})`,
      ...(errors?.length ? { errors } : {}),
      ...(retryAfter > 0 ? { retryAfter } : {}),
    };
  }
  if (error.status === "PARSING_ERROR") {
    // The server answered, but not with JSON (e.g. a proxy or hosting error page)
    const status = error.originalStatus;
    return status >= 400 ? { status, message: `Request failed (${status})` } : { status: 500, message: UNEXPECTED_RESPONSE_MESSAGE };
  }
  // FETCH_ERROR (offline, server down, CORS) or TIMEOUT_ERROR
  return { status: 0, message: NETWORK_ERROR_MESSAGE };
}

type GraphqlError = { message?: string; extensions?: { code?: string; errors?: unknown } };

// GraphQL error codes → the HTTP status the same problem has in REST
const GRAPHQL_STATUS: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  BAD_USER_INPUT: 400,
  GRAPHQL_VALIDATION_FAILED: 400,
  GRAPHQL_PARSE_FAILED: 400,
};

/** The first GraphQL error → ApiError */
function fromGraphqlErrors(errors: GraphqlError[]): ApiError {
  const first = errors[0] ?? {};
  const status = GRAPHQL_STATUS[first.extensions?.code ?? ""] ?? 500;
  const { errors: fieldErrors } = readErrorBody({ errors: first.extensions?.errors });
  return {
    status,
    message: fieldErrors?.[0]?.message ?? first.message ?? "Something went wrong",
    ...(fieldErrors?.length ? { errors: fieldErrors } : {}),
  };
}

type Result = { data: unknown; error?: undefined } | { error: ApiError; data?: undefined };

const rest: BaseQueryFn<string | FetchArgs, unknown, ApiError> = async (args, api, extraOptions) => {
  const result = await http(args, api, extraOptions);
  if (result.error) return { error: toApiError(result.error, result.meta?.response) };
  return { data: result.data };
};

// GraphQL answers 200 with { data, errors } for most failures, so errors are read from the body
const graphql: BaseQueryFn<GraphqlArgs, unknown, ApiError> = async ({ graphql: query, variables }, api, extraOptions) => {
  const result = await http({ url: "/graphql", method: "POST", body: { query, variables } }, api, extraOptions);
  const body = (result.error ? (result.error as { data?: unknown }).data : result.data) as
    | { data?: unknown; errors?: GraphqlError[] }
    | undefined;

  if (Array.isArray(body?.errors) && body.errors.length > 0) return { error: fromGraphqlErrors(body.errors) };
  if (result.error) return { error: toApiError(result.error, result.meta?.response) };
  return { data: body?.data };
};

/** Every AI endpoint lives under /api/ai/ */
function isAiRequest(args: ApiArgs): boolean {
  const url = typeof args === "string" ? args : "url" in args ? args.url : "";
  return url.startsWith("/api/ai/");
}

export const AI_LIMIT_MESSAGE = "Too many AI requests, try again later";
export const AI_UNAVAILABLE_MESSAGE = "AI features are not available right now";
export const SESSION_EXPIRED_MESSAGE = "Your session has expired. Please log in again.";

/** 429 message, with the wait from the Retry-After header when the server sent one */
function aiLimitMessage(retryAfter?: number): string {
  if (!retryAfter) return AI_LIMIT_MESSAGE;
  const minutes = Math.ceil(retryAfter / 60);
  return retryAfter < 60
    ? `Too many AI requests, try again in ${retryAfter} seconds`
    : `Too many AI requests, try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

/**
 * Central error handling: every request of the app passes here, so these rules hold everywhere
 * without any page having to remember them:
 * - 401 with a token → logout (ProtectedRoute then redirects to /login) and say why
 * - 429 from an AI endpoint → "Too many AI requests..." (with the Retry-After wait), as a toast and as
 *   the error message (other 429s keep the server's "Too many requests..." message)
 * - 503 from an AI endpoint → "AI features are not available right now" (other 503s, such as
 *   "Google sign-in is not configured", keep the server's message and are shown by their page)
 * - network failure → the offline banner (uiSlice.serverUnreachable) until a request succeeds again
 * 400 (form fields), 404 (not-found state) and other errors are left to the page that made the request.
 */
const baseQueryWithAuth: BaseQueryFn<ApiArgs, unknown, ApiError> = async (args, api, extraOptions) => {
  const state = api.getState() as RootState;
  const hadToken = Boolean(state.auth.token);
  const result: Result = isGraphql(args) ? await graphql(args, api, extraOptions) : await rest(args, api, extraOptions);
  const { error } = result;

  if (!error) {
    if ((api.getState() as RootState).ui.serverUnreachable) api.dispatch(connectionChanged({ reachable: true }));
    return result;
  }

  switch (error.status) {
    case 0:
      api.dispatch(connectionChanged({ reachable: false }));
      return result;
    case 401:
      // Only an expired/invalid token logs out. A 401 without a token (wrong password on the
      // login form) is a normal error for that form.
      if (hadToken) {
        api.dispatch(logout());
        api.dispatch(toastShown("info", SESSION_EXPIRED_MESSAGE));
      }
      return result;
    case 429: {
      // Non-AI 429 (the server's general rate limit, e.g. 5 logins a minute): keep the server's message
      if (!isAiRequest(args)) return result;
      const message = aiLimitMessage(error.retryAfter);
      api.dispatch(toastShown("error", message));
      return { error: { ...error, message } };
    }
    case 503:
      if (!isAiRequest(args)) return result;
      api.dispatch(toastShown("error", AI_UNAVAILABLE_MESSAGE));
      return { error: { ...error, message: AI_UNAVAILABLE_MESSAGE } };
    default:
      return result;
  }
};

/**
 * The base query used by the whole API. Queries (never mutations) are retried up to 2 times
 * on network or server errors; a 4xx won't fix itself, so it is not retried.
 */
export const baseQuery = retry(baseQueryWithAuth, {
  retryCondition: (error, _args, { attempt, baseQueryApi }) => {
    const status = (error as ApiError).status;
    return baseQueryApi.type === "query" && attempt <= 2 && !(status >= 400 && status < 500);
  },
});
