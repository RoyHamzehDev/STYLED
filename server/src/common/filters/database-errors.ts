import { Prisma } from "../../../generated/prisma/client.js";

// Errors raised by our own triggers (RAISE EXCEPTION ... USING ERRCODE = 'ST00x'),
// see prisma/migrations/20261128174703_db_business_logic/migration.sql
const TRIGGER_MESSAGES: Record<string, string> = {
  ST001: "One or more items were not found", // item belongs to another user
  ST002: "An outfit can have at most 10 items",
  ST003: "You can only log wears for your own outfits",
};

// CHECK constraint violations (SQLSTATE 23514), keyed by constraint name
const CHECK_MESSAGES: Record<string, string> = {
  ClothingItem_name_not_blank: "Name is required",
  ClothingItem_colors_not_empty: "Pick at least one color",
  Outfit_name_not_blank: "Name is required",
  OutfitWear_wornOn_not_future: "The wear date cannot be in the future",
};

const CHECK_VIOLATION = "23514";

/**
 * Turns a database business-rule error into a message that is safe to show to the user.
 * With the pg driver adapter, Prisma wraps the original PostgreSQL error in
 * `meta.driverAdapterError.cause`, which holds the SQLSTATE (`originalCode`) and the message.
 *
 * @param exception - anything thrown while handling a request
 * @returns the friendly message for a trigger, CHECK or duplicate-wear error, or `null` for any other error
 */
export function getDatabaseRuleMessage(exception: unknown): string | null {
  if (!(exception instanceof Prisma.PrismaClientKnownRequestError)) return null;

  // Unique violation (Prisma P2002). OutfitWear's only unique constraint besides its id
  // is (outfitId, wornOn): the same outfit logged twice on one day.
  if (exception.code === "P2002" && exception.meta?.modelName === "OutfitWear") {
    return "This outfit is already logged for that day";
  }

  const cause = (exception.meta?.driverAdapterError as { cause?: { originalCode?: unknown; originalMessage?: unknown } } | undefined)?.cause;
  const code = typeof cause?.originalCode === "string" ? cause.originalCode : undefined;
  if (!code) return null;

  const triggerMessage = TRIGGER_MESSAGES[code];
  if (triggerMessage) return triggerMessage;

  if (code === CHECK_VIOLATION) {
    // PostgreSQL's message: new row for relation "X" violates check constraint "Name"
    const message = typeof cause?.originalMessage === "string" ? cause.originalMessage : "";
    const constraint = /check constraint "([^"]+)"/.exec(message)?.[1];
    return (constraint && CHECK_MESSAGES[constraint]) || "Invalid data";
  }

  return null;
}
