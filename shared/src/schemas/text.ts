import { z } from "zod";

// PostgreSQL text values cannot contain the NUL character (\u0000): a query with one fails inside
// the database ("invalid byte sequence for encoding UTF8: 0x00"), which used to surface as a 500.
// Every text field that can reach the database is built from text() below, so such input is a
// normal 400 validation error instead.
export const INVALID_CHARACTERS = "Invalid characters";
const NO_NUL = /^[^\u0000]*$/;

/**
 * z.string() that rejects the NUL character. Use it instead of z.string() for user input:
 * text().trim().min(1, "Name is required").max(60)
 *
 * @returns a string schema with the NUL rule
 */
export function text() {
  return z.string().regex(NO_NUL, INVALID_CHARACTERS);
}

/**
 * An email: the NUL rule first, then the usual email check, lower-cased.
 * (z.email() alone also rejects NUL, but this way every field reports it the same way.)
 *
 * @param message - the "not an email" message
 */
export function email(message: string) {
  return text().pipe(z.email(message).toLowerCase());
}

/**
 * A URL: the NUL rule first (z.url() alone accepts a NUL character), then the URL check.
 *
 * @param message - the "not a URL" message
 */
export function url(message: string) {
  return text().pipe(z.url(message));
}
