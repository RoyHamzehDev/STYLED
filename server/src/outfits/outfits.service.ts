import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { CreateOutfitDto, SurpriseQueryDto, UpdateOutfitDto } from "@styled/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { UploadsService } from "../uploads/uploads.service.js";

// The normal client or the one of an open $transaction, so a method can run inside a transaction
export type Db = PrismaService | Prisma.TransactionClient;

// Fetch the outfit's items through the join table
const outfitInclude = {
  clothingItems: { include: { clothingItem: true } },
} as const;

type OutfitWithItems = Prisma.OutfitGetPayload<{ include: typeof outfitInclude }>;

// Flatten { clothingItems: [{ clothingItem: {...} }] } into { items: [{...}] }
function toOutfitResponse(outfit: OutfitWithItems) {
  const { clothingItems, ...rest } = outfit;
  return { ...rest, items: clothingItems.map((link) => link.clothingItem) };
}

@Injectable()
export class OutfitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService
  ) {}

  async create(userId: number, { name, occasion, itemIds }: CreateOutfitDto) {
    await this.assertOwnsItems(userId, itemIds);

    // Create the outfit and its join rows in one query (nested create)
    const outfit = await this.prisma.outfit.create({
      data: {
        name,
        occasion: occasion ?? null,
        userId,
        clothingItems: {
          create: itemIds.map((clothingItemId) => ({ clothingItemId })),
        },
      },
      include: outfitInclude,
    });

    return toOutfitResponse(outfit);
  }

  async findAll(userId: number) {
    const outfits = await this.prisma.outfit.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: outfitInclude,
    });

    return outfits.map(toOutfitResponse);
  }

  /**
   * The user's outfits WITHOUT their items (used by GraphQL, where `items` is a field resolver
   * that is only loaded, through a DataLoader, when the query asks for it).
   *
   * @param userId - the logged-in user
   * @param favoritesOnly - true = only outfits marked as favorite
   * @returns the outfits, newest first
   */
  list(userId: number, favoritesOnly?: boolean | null) {
    return this.prisma.outfit.findMany({
      where: { userId, ...(favoritesOnly ? { isFavorite: true } : {}) },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * Random unsaved outfit suggestion. The picking happens in the database: the stored function
   * surprise_outfit() returns the chosen ids in display order [outerwear?, top, bottom, footwear?],
   * or an empty array when the user has no top or no bottom (for that season).
   *
   * @param userId - the logged-in user
   * @param query - optional `season` filter (already validated by SurpriseQuerySchema)
   * @returns the suggested clothing items, in display order
   * @throws BadRequestException when the user lacks a top or a bottom
   */
  async surprise(userId: number, { season }: SurpriseQueryDto) {
    // Tagged template: userId and season are sent as query parameters, never pasted into the SQL
    const [row] = await this.prisma.$queryRaw<{ ids: number[] }[]>`
      SELECT surprise_outfit(${userId}::integer, ${season ?? null}::text) AS ids
    `;
    const ids = row?.ids ?? [];

    if (ids.length === 0) {
      throw new BadRequestException("Add at least one top and one bottom to use Surprise Me");
    }

    // findMany does not keep the order of `in`, so put the items back in the function's order
    const items = await this.prisma.clothingItem.findMany({ where: { id: { in: ids }, userId } });
    return ids.flatMap((id) => items.find((item) => item.id === id) ?? []);
  }

  async findOne(userId: number, id: number) {
    const outfit = await this.prisma.outfit.findFirst({
      where: { id, userId },
      include: outfitInclude,
    });

    if (!outfit) {
      throw new NotFoundException("Outfit not found");
    }

    return toOutfitResponse(outfit);
  }

  async update(userId: number, id: number, { name, occasion, itemIds, isFavorite }: UpdateOutfitDto) {
    await this.findOwned(userId, id);

    if (itemIds) {
      await this.assertOwnsItems(userId, itemIds);
    }

    // Only include the fields that were actually sent (occasion: null clears it)
    const data: Prisma.OutfitUpdateInput = {};
    if (name !== undefined) data.name = name;
    if (occasion !== undefined) data.occasion = occasion;
    if (isFavorite !== undefined) data.isFavorite = isFavorite;

    // All or nothing: replacing items and updating the outfit succeed together.
    // Limits raised from Prisma's defaults (maxWait 2 s, timeout 5 s): opening a new connection
    // to Neon can take several seconds, which made the transaction time out with a 500.
    const outfit = await this.prisma.$transaction(async (tx) => {
      if (itemIds) {
        await tx.outfitClothingItem.deleteMany({ where: { outfitId: id } });
        await tx.outfitClothingItem.createMany({
          data: itemIds.map((clothingItemId) => ({ outfitId: id, clothingItemId })),
        });
      }

      return tx.outfit.update({
        where: { id },
        data,
        include: outfitInclude,
      });
    }, { maxWait: 10000, timeout: 15000 });

    return toOutfitResponse(outfit);
  }

  async remove(userId: number, id: number) {
    await this.findOwned(userId, id);
    // The database cascade also deletes the outfit's Daily Looks; their private selfies live in
    // Cloudinary, so remember them and delete them once the database delete succeeded
    const posts = await this.prisma.outfitPost.findMany({ where: { outfitId: id }, select: { imagePublicId: true } });
    await this.prisma.outfit.delete({ where: { id } });
    await this.uploads.deleteLooks(posts.map((post) => post.imagePublicId));
  }

  /**
   * Ownership check shared by REST, GraphQL and WearsService:
   * another user's outfit gets the same 404 as a missing one.
   *
   * @param userId - the logged-in user
   * @param id - the outfit id
   * @param db - pass a transaction client to run the check inside that transaction
   * @returns the outfit row (without items)
   * @throws NotFoundException "Outfit not found"
   */
  async findOwned(userId: number, id: number, db: Db = this.prisma) {
    const outfit = await db.outfit.findFirst({ where: { id, userId } });
    if (!outfit) {
      throw new NotFoundException("Outfit not found");
    }
    return outfit;
  }

  // Every item must exist AND belong to this user
  private async assertOwnsItems(userId: number, itemIds: number[]) {
    const ownedCount = await this.prisma.clothingItem.count({
      where: { id: { in: itemIds }, userId },
    });

    if (ownedCount !== itemIds.length) {
      throw new BadRequestException("One or more items were not found");
    }
  }
}
