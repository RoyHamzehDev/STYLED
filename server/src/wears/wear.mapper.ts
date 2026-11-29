import type { OutfitWear as OutfitWearRow } from "../../generated/prisma/client.js";
import type { OutfitWear } from "./models/outfit-wear.model.js";

/**
 * Converts a database row into the GraphQL OutfitWear shape.
 * Prisma returns a DATE column as a Date at midnight UTC, so the first 10 characters of its
 * ISO string are exactly the stored day.
 *
 * @param row - an OutfitWear row from Prisma
 * @returns the same wear with `wornOn` as "YYYY-MM-DD"
 */
export function toOutfitWear(row: OutfitWearRow): OutfitWear & { userId: number } {
  return { ...row, wornOn: row.wornOn.toISOString().slice(0, 10) };
}
