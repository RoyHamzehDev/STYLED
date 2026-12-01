import { Injectable } from "@nestjs/common";
import type { Category, Color, Season, Style } from "../../generated/prisma/enums.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { WardrobeStats } from "./models/wardrobe-stats.model.js";

// One row of the "UnwornItems" view
interface UnwornItemRow {
  id: number;
  name: string;
  category: Category;
  styles: Style[];
  colors: Color[];
  seasons: Season[];
  imageUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const EMPTY_STATS: WardrobeStats = {
  totalItems: 0, tops: 0, bottoms: 0, dresses: 0, outerwear: 0, footwear: 0,
  accessories: 0, other: 0, totalOutfits: 0, favoriteOutfits: 0, totalWears: 0, itemsWithoutPhoto: 0,
};

// Reads the database views created in the db_business_logic migration. Prisma has no model for
// views here, so we use $queryRaw: a tagged template, so ${userId} is sent as a query parameter.
@Injectable()
export class InsightsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The user's wardrobe numbers, computed by the "WardrobeStats" view.
   *
   * @param userId - the logged-in user
   * @returns item counts (total and per category), outfit counts and total wears
   */
  async wardrobeStats(userId: number): Promise<WardrobeStats> {
    const [row] = await this.prisma.$queryRaw<(WardrobeStats & { userId: number })[]>`
      SELECT * FROM "WardrobeStats" WHERE "userId" = ${userId}
    `;
    if (!row) return EMPTY_STATS; // only if the user was deleted after logging in
    const { userId: _userId, ...stats } = row;
    return stats;
  }

  /**
   * The user's never-worn items, from the "UnwornItems" view.
   *
   * @param userId - the logged-in user
   * @returns the items, newest first, with wearCount 0 and lastWornAt null (true by definition)
   */
  async unwornItems(userId: number) {
    // Enum arrays are cast to text[]: the pg driver only turns arrays of KNOWN types into JS arrays
    const rows = await this.prisma.$queryRaw<UnwornItemRow[]>`
      SELECT id, name, category::text AS category, styles::text[] AS styles, colors::text[] AS colors,
             seasons::text[] AS seasons, "imageUrl", "createdAt", "updatedAt"
      FROM "UnwornItems"
      WHERE "userId" = ${userId}
      ORDER BY "createdAt" DESC
    `;
    return rows.map((row) => ({ ...row, wearCount: 0, lastWornAt: null }));
  }
}
