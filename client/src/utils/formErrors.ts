import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { getErrorMessage, getFieldErrors } from "../api/errors";

/**
 * Puts the server's 400 validation errors ({ errors: [{ field, message }] }) under the matching
 * form inputs, so a rule only the server knows (or a REST/GraphQL check) shows where it belongs.
 *
 * @param error - whatever the failed request threw (any non-400 error is ignored)
 * @param setError - React Hook Form's setError
 * @param fields - the form's field names; errors for other fields are not mapped
 * @returns true when at least one error was placed under a field
 */
export function applyFieldErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): boolean {
  let applied = false;
  for (const { field, message } of getFieldErrors(error)) {
    const name = fields.find((f) => f === field);
    if (name) {
      setError(name, { message });
      applied = true;
    }
  }
  return applied;
}

/**
 * The banner message above a form: nothing when the error was a 400 whose messages are already
 * under the fields, otherwise the error's message.
 *
 * @param error - the failed request's error, or a falsy value
 * @param fields - the form's field names
 */
export function formBannerMessage(error: unknown, fields: readonly string[]): string | undefined {
  if (!error) return undefined;
  const fieldErrors = getFieldErrors(error);
  if (fieldErrors.length > 0 && fieldErrors.every((e) => fields.includes(e.field))) return undefined;
  return getErrorMessage(error);
}
