import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { CreateOutfitDto, CreateOutfitFromPhotoDto, SurpriseQueryDto, UpdateOutfitDto } from "@styled/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import type { Db } from "../prisma/db.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { ItemsService } from "../items/items.service.js";
import { preparePrivatePhoto } from "../uploads/private-photo.js";
import { UploadsService } from "../uploads/uploads.service.js";

// Fetch the outfit's items through the join table
const outfitInclude = {
  clothingItems: { include: { clothingItem: true } },
} as const;

type OutfitWithItems = Prisma.OutfitGetPayload<{ include: typeof outfitInclude }>;


@Injectable()
export class OutfitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
    private readonly items: ItemsService
  ) {}

  /**
   * Creates the outfit and its item links in one query.
   * @param userId - the logged-in user (from the JWT)
   * @param dto - name, occasion?, itemIds
   * @returns the outfit with its items (API shape)
   */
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

    return this.toResponse(outfit);
  }

  /**
   * Creates an outfit from a photo: the photo becomes the outfit's PRIVATE cover, and pieces that
   * are not in the wardrobe yet become items without a photo. No AI call (the user already
   * confirmed the pieces after POST /api/ai/outfit-photo/analyze), and no wear or Daily Look.
   *
   * Order of work, so that nothing is left half-done:
   * 1. cheap checks (photo is a real image, items are the user's)
   * 2. upload the cover to Cloudinary (slow, outside the transaction)
   * 3. ONE transaction: new photo-less items → outfit with its items and cover
   * 4. if step 3 fails, delete the uploaded cover again, so no orphan photo remains
   *
   * @param userId - the logged-in user
   * @param photo - the uploaded outfit photo
   * @param dto - name, optional occasion, itemIds and newItems
   * @returns the new outfit (items included, coverImageUrl signed) and the ids of the created items
   * @throws BadRequestException for someone else's items or a file that is not an image
   */
  async createFromPhoto(userId: number, photo: Buffer, dto: CreateOutfitFromPhotoDto) {
    const jpeg = await preparePrivatePhoto(photo);
    await this.assertOwnsItems(userId, dto.itemIds); // fail fast, before spending an upload

    const coverImagePublicId = await this.uploads.uploadPrivateImage(jpeg, userId, "outfits");
    try {
      const { outfit, newItemIds } = await this.prisma.$transaction(
        async (tx) => {
          await this.assertOwnsItems(userId, dto.itemIds, tx);
          // No crop of the private photo is used as a clothing photo: see ItemsService.createWithoutPhoto
          const newItems = await this.items.createWithoutPhoto(userId, dto.newItems, tx);
          const itemIds = [...dto.itemIds, ...newItems.map((item) => item.id)];

          const outfit = await tx.outfit.create({
            data: {
              userId,
              name: dto.name,
              occasion: dto.occasion ?? null,
              coverImagePublicId,
              clothingItems: { create: itemIds.map((clothingItemId) => ({ clothingItemId })) },
            },
            include: outfitInclude,
          });
          return { outfit, newItemIds: newItems.map((item) => item.id) };
        },
        { maxWait: 10000, timeout: 15000 } // see update(): opening a Neon connection can take seconds
      );
      return { outfit: this.toResponse(outfit), newItemIds };
    } catch (error) {
      // The transaction was rolled back (nothing was written), so the cover must go too
      await this.uploads.deletePrivateImages([coverImagePublicId]);
      throw error;
    }
  }

  /**
   * Sets or replaces an outfit's private cover photo. The old cover is deleted from Cloudinary
   * only after the database points to the new one.
   *
   * @param userId - the logged-in user
   * @param id - the outfit id
   * @param photo - the new cover photo
   * @returns the updated outfit with a freshly signed coverImageUrl
   * @throws NotFoundException when the outfit is missing or another user's
   */
  async setCover(userId: number, id: number, photo: Buffer) {
    const jpeg = await preparePrivatePhoto(photo);
    const { coverImagePublicId: oldCover } = await this.findOwned(userId, id);

    const coverImagePublicId = await this.uploads.uploadPrivateImage(jpeg, userId, "outfits");
    let outfit: OutfitWithItems;
    try {
      outfit = await this.prisma.outfit.update({ where: { id }, data: { coverImagePublicId }, include: outfitInclude });
    } catch (error) {
      await this.uploads.deletePrivateImages([coverImagePublicId]);
      throw error;
    }
    await this.uploads.deletePrivateImages([oldCover]);
    return this.toResponse(outfit);
  }

  /**
   * The user's outfits with items and signed cover links.
   * @param userId - the logged-in user (from the JWT)
   * @returns the outfits (API shape)
   */
  async findAll(userId: number) {
    const outfits = await this.prisma.outfit.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: outfitInclude,
    });

    return outfits.map((outfit) => this.toResponse(outfit));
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

  /**
   * One of the user's outfits.
   * @param userId - the logged-in user (from the JWT)
   * @param id - outfit id
   * @returns the outfit (API shape)
   * @throws NotFoundException when missing or not the user's
   */
  async findOne(userId: number, id: number) {
    const outfit = await this.prisma.outfit.findFirst({
      where: { id, userId },
      include: outfitInclude,
    });

    if (!outfit) {
      throw new NotFoundException("Outfit not found");
    }

    return this.toResponse(outfit);
  }

  /**
   * Updates the outfit; replacing the items and the update run in one transaction.
   * @param userId - the logged-in user (from the JWT)
   * @param id - outfit id
   * @param dto - name?, occasion? (null clears), itemIds?, isFavorite?
   * @returns the updated outfit (API shape)
   * @throws NotFoundException when missing or not the user's
   */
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

    return this.toResponse(outfit);
  }

  /**
   * Deletes the outfit, then its cover and Daily Look images in Cloudinary.
   * @param userId - the logged-in user (from the JWT)
   * @param id - outfit id
   * @throws NotFoundException when missing or not the user's
   */
  async remove(userId: number, id: number) {
    const { coverImagePublicId } = await this.findOwned(userId, id);
    // The database cascade also deletes the outfit's Daily Looks. Their selfies and the outfit's
    // cover live in Cloudinary, so remember them and delete them once the database delete succeeded
    const posts = await this.prisma.outfitPost.findMany({ where: { outfitId: id }, select: { imagePublicId: true } });
    await this.prisma.outfit.delete({ where: { id } });
    await this.uploads.deletePrivateImages([coverImagePublicId, ...posts.map((post) => post.imagePublicId)]);
  }

  /**
   * The REST shape of an outfit: { clothingItems: [{ clothingItem }] } flattened into { items },
   * and the private cover's public id replaced by a signed link valid for 15 minutes (or null).
   *
   * @param outfit - an outfit row with its items
   * @returns the outfit as sent to the client
   */
  toResponse(outfit: OutfitWithItems) {
    const { clothingItems, coverImagePublicId, ...rest } = outfit;
    return {
      ...rest,
      coverImageUrl: coverImagePublicId ? this.uploads.privateImageUrl(coverImagePublicId) : null,
      items: clothingItems.map((link) => link.clothingItem),
    };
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

  // Every item must exist AND belong to this user (pass `db` to check inside a transaction)
  private async assertOwnsItems(userId: number, itemIds: number[], db: Db = this.prisma) {
    const ownedCount = await db.clothingItem.count({
      where: { id: { in: itemIds }, userId },
    });

    if (ownedCount !== itemIds.length) {
      throw new BadRequestException("One or more items were not found");
    }
  }
}
