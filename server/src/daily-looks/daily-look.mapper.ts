import type { OutfitPost } from "../../generated/prisma/client.js";
import type { DailyLook } from "./models/daily-look.model.js";

/** A post row as the resolvers pass it around: the GraphQL fields plus the private image id */
export type DailyLookRow = DailyLook & { imagePublicId: string; userId: number };

/**
 * Converts a database row into the DailyLook shape (postedOn as "YYYY-MM-DD", like wornOn).
 *
 * @param row - an OutfitPost row from Prisma
 * @returns the row with postedOn as a plain date string
 */
export function toDailyLook(row: OutfitPost): DailyLookRow {
  return { ...row, postedOn: row.postedOn.toISOString().slice(0, 10) };
}
