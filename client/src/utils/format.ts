// Turns enum values into labels: "OUTERWEAR" -> "Outerwear".
export function formatEnum(value: string): string {
  return value.charAt(0) + value.slice(1).toLowerCase();
}

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

// ISO date string from the API -> "Oct 27, 2026".
export function formatDate(iso: string): string {
  return dateFormatter.format(new Date(iso));
}

/**
 * A calendar day from the API ("2026-12-01", e.g. wornOn, postedOn) -> "Dec 1, 2026".
 * Parsed as LOCAL midnight: new Date("2026-12-01") would be UTC midnight, which shows as
 * Nov 30 in timezones behind UTC.
 */
export function formatDay(day: string): string {
  return dateFormatter.format(new Date(`${day}T00:00:00`));
}

/** Today in the user's timezone as "YYYY-MM-DD" (the server accepts up to one day ahead of UTC) */
export function todayLocal(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Pre-tick threshold for AI matches: below it, the match is shown but left unticked */
export const CONFIDENT_MATCH = 0.6;

/** AI confidence 0..1 -> a short label for the UI */
export function confidenceLabel(confidence: number): string {
  if (confidence >= 0.8) return "Very likely";
  if (confidence >= CONFIDENT_MATCH) return "Likely";
  return "Not sure";
}
