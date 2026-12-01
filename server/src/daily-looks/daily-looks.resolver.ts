import { UseGuards } from "@nestjs/common";
import { Args, Context, Mutation, Parent, Query, ResolveField, Resolver } from "@nestjs/graphql";
import {
  ByIdSchema,
  MyDailyLooksSchema,
  UpdateDailyLookSchema,
  type MyDailyLooksDto,
  type UpdateDailyLookDto,
} from "@styled/shared";
import { GqlAuthGuard } from "../auth/gql-auth.guard.js";
import { GqlUserId } from "../auth/gql-user-id.decorator.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import type { GqlContext } from "../graphql/gql-context.js";
import { Outfit } from "../outfits/models/outfit.model.js";
import { ByIdArgs } from "../outfits/outfits.args.js";
import { PRIVATE_URL_TTL_SECONDS, UploadsService } from "../uploads/uploads.service.js";
import { OutfitWear } from "../wears/models/outfit-wear.model.js";
import type { DailyLookRow } from "./daily-look.mapper.js";
import { MyDailyLooksArgs, UpdateDailyLookArgs } from "./daily-looks.args.js";
import { DailyLooksService } from "./daily-looks.service.js";
import { DailyLook, DailyLookItem } from "./models/daily-look.model.js";

@Resolver(() => DailyLook)
@UseGuards(GqlAuthGuard)
export class DailyLooksResolver {
  constructor(
    private readonly looks: DailyLooksService,
    private readonly uploads: UploadsService
  ) {}

  /**
   * query { myDailyLooks(limit: 10) { postedOn imageUrl items { confidence item { name } } } }
   *
   * @param userId - the logged-in user
   * @param args - limit (default 20)
   * @returns the user's looks, most recent day first
   */
  @Query(() => [DailyLook], { description: "The logged-in user's Daily Looks, most recent first" })
  myDailyLooks(@GqlUserId() userId: number, @Args(new ZodValidationPipe(MyDailyLooksSchema)) args: MyDailyLooksArgs) {
    return this.looks.list(userId, (args as MyDailyLooksDto).limit);
  }

  /**
   * @param userId - the logged-in user
   * @param args - the look id
   * @returns the look (NOT_FOUND if missing or another user's)
   */
  @Query(() => DailyLook, { description: "One of the logged-in user's Daily Looks" })
  dailyLook(@GqlUserId() userId: number, @Args(new ZodValidationPipe(ByIdSchema)) args: ByIdArgs) {
    return this.looks.findOwned(userId, args.id);
  }

  /**
   * @param userId - the logged-in user
   * @param args - look id and the new caption (null clears it)
   * @returns the updated look
   */
  @Mutation(() => DailyLook, { description: "Change or clear a Daily Look's caption" })
  updateDailyLook(@GqlUserId() userId: number, @Args(new ZodValidationPipe(UpdateDailyLookSchema)) args: UpdateDailyLookArgs) {
    const { id, caption } = args as UpdateDailyLookDto;
    return this.looks.updateCaption(userId, id, caption);
  }

  /**
   * Deletes the look, its wear (database trigger → counts recalculated) and its photo.
   *
   * @param userId - the logged-in user
   * @param args - the look id
   * @returns true
   */
  @Mutation(() => Boolean, { description: "Delete a Daily Look, its photo and the wear it logged" })
  async deleteDailyLook(@GqlUserId() userId: number, @Args(new ZodValidationPipe(ByIdSchema)) args: ByIdArgs) {
    await this.looks.remove(userId, args.id);
    return true;
  }

  /**
   * Field resolver: a signed link to the private selfie, valid for 15 minutes. Generated on
   * every request (signing is a local computation, no network call).
   *
   * @param look - the parent look
   * @returns a temporary HTTPS URL
   */
  @ResolveField(() => String, { description: `Signed link to the photo, expires after ${PRIVATE_URL_TTL_SECONDS / 60} minutes` })
  imageUrl(@Parent() look: DailyLookRow) {
    return this.uploads.privateImageUrl(look.imagePublicId);
  }

  /** Field resolver: the outfit worn (batched by the outfitById DataLoader) */
  @ResolveField(() => Outfit)
  outfit(@Parent() look: DailyLookRow, @Context() ctx: GqlContext) {
    return ctx.loaders.outfitById.load(look.outfitId);
  }

  /** Field resolver: the wear this look logged (batched by the wearById DataLoader) */
  @ResolveField(() => OutfitWear)
  wear(@Parent() look: DailyLookRow, @Context() ctx: GqlContext) {
    return ctx.loaders.wearById.load(look.wearId);
  }

  /** Field resolver: the tagged items with their confidence (batched by postItemsByPostId) */
  @ResolveField(() => [DailyLookItem])
  items(@Parent() look: DailyLookRow, @Context() ctx: GqlContext) {
    return ctx.loaders.postItemsByPostId.load(look.id);
  }
}
