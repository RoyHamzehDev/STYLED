import { Injectable, NotFoundException } from "@nestjs/common";
import type { CreateItemDto, ItemFilters, NewItemDto, UpdateItemDto } from "@styled/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import type { Db } from "../prisma/db.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { stripUndefined } from "../common/utils/strip-undefined.js";

@Injectable()
export class ItemsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates an item for the user.
   * @param userId - the logged-in user (from the JWT)
   * @param dto - the validated item
   * @returns the created item
   */
  create(userId: number, dto: CreateItemDto) {
    return this.prisma.clothingItem.create({
      // No imageUrl sent = created without a photo (null = "needs photo")
      data: { ...dto, imageUrl: dto.imageUrl ?? null, userId },
    });
  }

  /**
   * Creates wardrobe items WITHOUT a photo (imageUrl null = "needs photo"), as one step of a Daily
   * Look or outfit-from-photo transaction. The user adds a real photo later with PATCH /api/items/:id.
   *
   * Why not cut the piece out of the uploaded photo and use that as the item's photo? Because
   * that photo is PRIVATE (a selfie, or an outfit cover with authenticated delivery and expiring
   * signed links) while clothing photos are PUBLIC URLs that anyone holding them can open. A crop
   * would copy part of a private picture (possibly the user's body or face) into a public file,
   * so new items simply have no photo until the user chooses one.
   *
   * Created one by one (at most 10) so the returned items are in the same order as `items`.
   *
   * @param userId - the owner
   * @param items - name, category, colors, styles, seasons (confidence is not stored on the item)
   * @param db - the transaction client of the caller
   * @returns the created items, in input order
   */
  async createWithoutPhoto(userId: number, items: NewItemDto[], db: Db = this.prisma) {
    const created = [];
    for (const { confidence: _confidence, ...item } of items) {
      created.push(await db.clothingItem.create({ data: { ...item, imageUrl: null, userId } }));
    }
    return created;
  }

  /**
   * The user's items, newest first, with the filters that were sent.
   * @param userId - the logged-in user (from the JWT)
   * @param filters - category, style, color, season, search (all optional)
   * @returns the matching items
   */
  findAll(userId: number, { category, style, color, season, search }: ItemFilters) {
    // Always limited to the logged-in user's items
    const where: Prisma.ClothingItemWhereInput = { userId };

    // Add each filter only if it was sent
    if (category) where.category = category;
    if (style) where.styles = { has: style };
    if (color) where.colors = { has: color };
    if (season) where.seasons = { has: season };
    if (search) where.name = { contains: search, mode: "insensitive" };

    return this.prisma.clothingItem.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * One clothing item of the logged-in user.
   *
   * @param userId - the logged-in user
   * @param id - the item id (already validated by ParseIdPipe)
   * @returns the item
   * @throws NotFoundException when the item does not exist or belongs to another user
   */
  findOne(userId: number, id: number) {
    return this.findOwned(userId, id);
  }

  /**
   * Updates the user's item.
   * @param userId - the logged-in user (from the JWT)
   * @param id - item id
   * @param dto - the fields to change
   * @returns the updated item
   * @throws NotFoundException when missing or not the user's
   */
  async update(userId: number, id: number, dto: UpdateItemDto) {
    await this.findOwned(userId, id);

    return this.prisma.clothingItem.update({
      where: { id },
      data: stripUndefined(dto),
    });
  }

  /**
   * Deletes the user's item (its outfit links cascade).
   * @param userId - the logged-in user (from the JWT)
   * @param id - item id
   * @throws NotFoundException when missing or not the user's
   */
  async remove(userId: number, id: number) {
    await this.findOwned(userId, id);
    await this.prisma.clothingItem.delete({ where: { id } });
  }

  // Ownership check: another user's item gets the same 404 as a missing one
  private async findOwned(userId: number, id: number) {
    const item = await this.prisma.clothingItem.findFirst({
      where: { id, userId },
    });

    if (!item) {
      throw new NotFoundException("Item not found");
    }

    return item;
  }
}
