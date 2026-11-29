import DataLoader from "dataloader";
import type { ClothingItem, Outfit } from "../../generated/prisma/client.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { toOutfitWear } from "../wears/wear.mapper.js";

/**
 * Groups rows by a key, returning one array per requested key IN THE SAME ORDER as the keys.
 * DataLoader requires that order: result[i] must belong to keys[i].
 */
function groupBy<Row>(keys: readonly number[], rows: Row[], keyOf: (row: Row) => number): Row[][] {
  const groups = new Map<number, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return keys.map((key) => groups.get(key) ?? []);
}

/**
 * Creates the DataLoaders for ONE GraphQL request (called from the context factory).
 *
 * Why: `outfits { items { name } }` resolves `items` once per outfit. Without a loader that is
 * 1 query for the outfits + N queries for their items (the "N+1 problem"). A DataLoader collects
 * every `.load(outfitId)` made in the same tick and runs ONE query with `WHERE outfitId IN (...)`.
 * It also caches per request, so asking for the same outfit twice hits the database once.
 *
 * Ownership: loaders are keyed by ids that came from already user-scoped rows (the user's own
 * outfits or wears), so they cannot reach another user's data.
 *
 * @param prisma - the shared Prisma client
 * @returns the loaders, stored in the context as `loaders`
 */
export function createLoaders(prisma: PrismaService) {
  return {
    // outfitId → the outfit's clothing items (through the join table)
    itemsByOutfitId: new DataLoader<number, ClothingItem[]>(async (outfitIds) => {
      const links = await prisma.outfitClothingItem.findMany({
        where: { outfitId: { in: [...outfitIds] } },
        include: { clothingItem: true },
        orderBy: { clothingItemId: "asc" },
      });
      return groupBy(outfitIds, links, (link) => link.outfitId).map((group) =>
        group.map((link) => link.clothingItem)
      );
    }),

    // outfitId → the outfit's wears, newest first
    wearsByOutfitId: new DataLoader<number, ReturnType<typeof toOutfitWear>[]>(async (outfitIds) => {
      const wears = await prisma.outfitWear.findMany({
        where: { outfitId: { in: [...outfitIds] } },
        orderBy: [{ wornOn: "desc" }, { id: "desc" }],
      });
      return groupBy(outfitIds, wears.map(toOutfitWear), (wear) => wear.outfitId);
    }),

    // outfitId → the outfit (for OutfitWear.outfit)
    outfitById: new DataLoader<number, Outfit | null>(async (outfitIds) => {
      const outfits = await prisma.outfit.findMany({ where: { id: { in: [...outfitIds] } } });
      return groupBy(outfitIds, outfits, (outfit) => outfit.id).map((group) => group[0] ?? null);
    }),
  };
}

export type Loaders = ReturnType<typeof createLoaders>;
