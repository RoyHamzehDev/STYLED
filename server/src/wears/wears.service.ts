import { Injectable, NotFoundException } from "@nestjs/common";
import type { LogWearDto } from "@styled/shared";
import { OutfitsService } from "../outfits/outfits.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { toOutfitWear } from "./wear.mapper.js";

// Wear tracking. This service only inserts/deletes OutfitWear rows: the database triggers
// recalculate ClothingItem.wearCount / lastWornAt, so this code never touches those columns.
@Injectable()
export class WearsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outfits: OutfitsService
  ) {}

  /**
   * Logs that the user wore one of their outfits.
   * Database rules that can still reject it (mapped to BAD_USER_INPUT): more than 1 day in the
   * future (CHECK), the same outfit already logged that day (unique), not the owner (trigger).
   *
   * @param userId - the logged-in user
   * @param dto - outfit id, optional day (YYYY-MM-DD, default today) and optional note
   * @returns the new wear
   * @throws NotFoundException when the outfit is missing or another user's
   */
  async log(userId: number, { outfitId, wornOn, note }: LogWearDto) {
    await this.outfits.findOwned(userId, outfitId);

    const wear = await this.prisma.outfitWear.create({
      data: {
        outfitId,
        userId,
        note,
        // A DATE column: midnight UTC of that day. Left out = the column default CURRENT_DATE.
        ...(wornOn ? { wornOn: new Date(`${wornOn}T00:00:00Z`) } : {}),
      },
    });
    return toOutfitWear(wear);
  }

  /**
   * Deletes one of the user's wears (the triggers then lower the items' wearCount).
   *
   * @param userId - the logged-in user
   * @param id - the wear id
   * @returns the deleted wear
   * @throws NotFoundException when the wear is missing or another user's
   */
  async remove(userId: number, id: number) {
    const wear = await this.prisma.outfitWear.findFirst({ where: { id, userId } });
    if (!wear) {
      throw new NotFoundException("Wear not found");
    }

    await this.prisma.outfitWear.delete({ where: { id } });
    return toOutfitWear(wear);
  }

  /**
   * The user's most recent wears, across all their outfits.
   *
   * @param userId - the logged-in user
   * @param limit - how many to return (1-100, validated by WearHistorySchema)
   * @returns wears, most recent day first
   */
  async history(userId: number, limit: number) {
    const wears = await this.prisma.outfitWear.findMany({
      where: { userId },
      orderBy: [{ wornOn: "desc" }, { id: "desc" }],
      take: limit,
    });
    return wears.map(toOutfitWear);
  }
}
