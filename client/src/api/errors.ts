// One error shape for every failed request, REST or GraphQL. The base query converts whatever
// went wrong (HTTP error, GraphQL error, network failure) into this, so components only ever
// check `status`, `message` and `errors`.

export type FieldError = { field: string; message: string };

export type ApiError = {
  /** HTTP status; 0 = the server could not be reached (offline, server down, CORS) */
  status: number;
  message: string;
  /** Validation errors (400), one per field */
  errors?: FieldError[];
  /** Seconds to wait, from the Retry-After header (429) */
  retryAfter?: number;
};

export const UNEXPECTED_RESPONSE_MESSAGE = "We got an unexpected answer from the server. Please try again.";

export const NETWORK_ERROR_MESSAGE = "Can't reach the server. Check your connection and try again.";

/**
 * Type guard: is this one of our ApiError objects? (RTK Query hooks type their `error` as
 * ApiError | SerializedError, the second one for unexpected exceptions thrown in our own code.)
 *
 * @param error - anything caught or read from a hook
 * @returns true when it has a numeric status and a message
 */
export function isApiError(error: unknown): error is ApiError {
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as ApiError).status === "number" &&
    typeof (error as ApiError).message === "string"
  );
}

/**
 * @param error - an ApiError, a SerializedError, an Error or undefined
 * @param fallback - used when there is no message
 * @returns a message that is safe to show to the user
 */
export function getErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (isApiError(error)) return error.message;
  if (typeof error === "object" && error !== null && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return fallback;
}

/**
 * @param error - anything
 * @returns the HTTP status for ApiErrors, undefined otherwise
 */
export function getErrorStatus(error: unknown): number | undefined {
  return isApiError(error) ? error.status : undefined;
}

/**
 * @param error - anything
 * @returns the field errors of a 400 validation error, or [] when there are none
 */
export function getFieldErrors(error: unknown): FieldError[] {
  return isApiError(error) && error.status === 400 ? (error.errors ?? []) : [];
}
