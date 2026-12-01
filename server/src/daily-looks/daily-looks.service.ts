import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { CreateDailyLookDto } from "@styled/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { DUPLICATE_LOOK_MESSAGE } from "../common/filters/database-errors.js";
import type { Db } from "../prisma/db.js";
import { ItemsService } from "../items/items.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { UploadsService } from "../uploads/uploads.service.js";
import { WearsService } from "../wears/wears.service.js";
import { toDailyLook, type DailyLookRow } from "./daily-look.mapper.js";
import { preparePrivatePhoto } from "../uploads/private-photo.js";

// `satisfies` checks the shape against Prisma's type while keeping the literal types for the result type
const lookInclude = {
  outfit: true,
  wear: true,
  items: { include: { clothingItem: true }, orderBy: [{ confidence: "desc" }, { clothingItemId: "asc" }] },
} satisfies Prisma.OutfitPostInclude;

/** "2026-11-29" → "Look of 29 Nov 2026" */
function lookName(day: string): string {
  const label = new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
  return `Look of ${label}`;
}

@Injectable()
export class DailyLooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
    private readonly wears: WearsService,
    private readonly items: ItemsService
  ) {}

  /**
   * Posts a Daily Look. Order of work, so that nothing is left half-done:
   * 1. cheap checks (photo is a real image, items are the user's, no look yet that day)
   * 2. upload the selfie to Cloudinary (slow, outside the transaction)
   * 3. ONE database transaction: new photo-less items → outfit (reused or created) → wear → post → post items
   * 4. if step 3 fails, delete the uploaded selfie again, so no orphan photo remains
   *
   * @param userId - the logged-in user
   * @param photo - the uploaded selfie
   * @param dto - itemIds (+ optional confidences), newItems, caption, wornOn
   * @returns the new look, with a signed image URL, whether an existing outfit was reused, and the
   *          ids of the items created without a photo
   * @throws BadRequestException for someone else's items; ConflictException (409) for a second look that day
   */
  async create(userId: number, photo: Buffer, dto: CreateDailyLookDto) {
    const jpeg = await preparePrivatePhoto(photo);
    const today = new Date().toISOString().slice(0, 10); // UTC, like the database's CURRENT_DATE
    const day = dto.wornOn ?? today;

    // Fail fast, before spending an upload (the transaction checks again, and the database
    // triggers and unique index check a third time)
    await this.assertOwnsItems(userId, dto.itemIds, this.prisma);
    await this.assertNoLookThatDay(userId, day, today);

    const imagePublicId = await this.uploads.uploadPrivateImage(jpeg, userId, "looks");
    try {
      const { postId, outfitReused, newItemIds } = await this.prisma.$transaction(
        async (tx) => {
          await this.assertOwnsItems(userId, dto.itemIds, tx);

          // Pieces not in the wardrobe yet become items WITHOUT a photo (see createWithoutPhoto for
          // why the selfie is never cropped into a clothing photo)
          const newItems = await this.items.createWithoutPhoto(userId, dto.newItems, tx);
          const itemIds = [...dto.itemIds, ...newItems.map((item) => item.id)];
          const confidences = [
            ...dto.itemIds.map((_, i) => dto.confidences?.[i] ?? 1),
            ...dto.newItems.map((item) => item.confidence),
          ];

          // An outfit with EXACTLY these items: all of its items are in the list, and as many.
          // With new items there can be none (they did not exist a moment ago).
          const existing =
            newItems.length > 0
              ? undefined
              : (
                  await tx.outfit.findMany({
                    where: { userId, clothingItems: { every: { clothingItemId: { in: itemIds } } } },
                    include: { clothingItems: { select: { clothingItemId: true } } },
                    orderBy: { createdAt: "asc" },
                  })
                ).find((outfit) => outfit.clothingItems.length === itemIds.length);

          const outfit =
            existing ??
            (await tx.outfit.create({
              data: {
                userId,
                name: lookName(day),
                clothingItems: { create: itemIds.map((clothingItemId) => ({ clothingItemId })) },
              },
            }));

          // The outfit may already be logged for that day (logWear without a photo): reuse that wear
          const loggedWear = await tx.outfitWear.findUnique({
            where: { outfitId_wornOn: { outfitId: outfit.id, wornOn: new Date(`${day}T00:00:00Z`) } },
          });
          const wear = loggedWear ?? (await this.wears.log(userId, { outfitId: outfit.id, wornOn: day, note: null }, tx));

          const post = await tx.outfitPost.create({
            data: {
              userId,
              outfitId: outfit.id,
              wearId: wear.id,
              imagePublicId,
              caption: dto.caption,
              items: {
                create: itemIds.map((clothingItemId, i) => ({ clothingItemId, confidence: confidences[i]! })),
              },
            },
          });
          return { postId: post.id, outfitReused: existing !== undefined, newItemIds: newItems.map((item) => item.id) };
        },
        // Same limits as OutfitsService.update: opening a Neon connection can take seconds
        { maxWait: 10000, timeout: 15000 }
      );

      const look = await this.prisma.outfitPost.findUniqueOrThrow({ where: { id: postId }, include: lookInclude });
      return { ...this.toResponse(look), outfitReused, newItemIds };
    } catch (error) {
      // The transaction was rolled back (nothing was written), so the photo must go too
      await this.uploads.deletePrivateImages([imagePublicId]);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && error.meta?.modelName === "OutfitPost") {
        throw this.duplicateLook(day, today); // two posts at the same moment: the unique index decided
      }
      throw error;
    }
  }

  /**
   * @param userId - the logged-in user
   * @param limit - how many (validated: 1-100)
   * @returns the user's looks, most recent day first
   */
  async list(userId: number, limit: number): Promise<DailyLookRow[]> {
    const posts = await this.prisma.outfitPost.findMany({ where: { userId }, orderBy: { postedOn: "desc" }, take: limit });
    return posts.map(toDailyLook);
  }

  /**
   * @param userId - the logged-in user
   * @param id - the post id
   * @returns the look
   * @throws NotFoundException when missing or another user's
   */
  async findOwned(userId: number, id: number): Promise<DailyLookRow> {
    const post = await this.prisma.outfitPost.findFirst({ where: { id, userId } });
    if (!post) {
      throw new NotFoundException("Daily Look not found");
    }
    return toDailyLook(post);
  }

  /**
   * @param userId - the logged-in user
   * @param id - the post id
   * @param caption - new caption, null clears it
   * @returns the updated look
   */
  async updateCaption(userId: number, id: number, caption: string | null): Promise<DailyLookRow> {
    await this.findOwned(userId, id);
    return toDailyLook(await this.prisma.outfitPost.update({ where: { id }, data: { caption } }));
  }

  /**
   * Deletes a look. A database trigger also deletes its wear (so wearCount / lastWornAt are
   * recalculated); the selfie is then deleted from Cloudinary.
   *
   * @param userId - the logged-in user
   * @param id - the post id
   */
  async remove(userId: number, id: number): Promise<void> {
    const post = await this.findOwned(userId, id);
    await this.prisma.outfitPost.delete({ where: { id } });
    await this.uploads.deletePrivateImages([post.imagePublicId]);
  }

  /**
   * The REST shape of a look (GraphQL builds the same data through field resolvers).
   *
   * @param look - a post with its outfit, wear and items
   * @returns the look with a freshly signed image URL
   */
  toResponse(look: Prisma.OutfitPostGetPayload<{ include: typeof lookInclude }>) {
    const { imagePublicId, outfit, wear, items, userId: _userId, ...post } = toDailyLook(look) as DailyLookRow & typeof look;
    return {
      ...post,
      imageUrl: this.uploads.privateImageUrl(imagePublicId),
      outfit: { id: outfit.id, name: outfit.name },
      wear: { id: wear.id, wornOn: wear.wornOn.toISOString().slice(0, 10) },
      items: items.map((link) => ({ confidence: link.confidence, item: link.clothingItem })),
    };
  }

  private async assertOwnsItems(userId: number, itemIds: number[], db: Db) {
    const owned = await db.clothingItem.count({ where: { id: { in: itemIds }, userId } });
    if (owned !== itemIds.length) {
      throw new BadRequestException("One or more items were not found");
    }
  }

  private async assertNoLookThatDay(userId: number, day: string, today: string) {
    const existing = await this.prisma.outfitPost.findUnique({
      where: { userId_postedOn: { userId, postedOn: new Date(`${day}T00:00:00Z`) } },
    });
    if (existing) throw this.duplicateLook(day, today);
  }

  private duplicateLook(day: string, today: string) {
    return new ConflictException(day === today ? "You already posted a look today" : DUPLICATE_LOOK_MESSAGE);
  }
}
