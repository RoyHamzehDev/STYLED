import { UseGuards } from "@nestjs/common";
import { Args, Context, Mutation, Parent, Query, ResolveField, Resolver } from "@nestjs/graphql";
import { ByIdSchema, LogWearSchema, WearHistorySchema, type LogWearDto, type WearHistoryDto } from "@styled/shared";
import { GqlAuthGuard } from "../auth/gql-auth.guard.js";
import { GqlUserId } from "../auth/gql-user-id.decorator.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import type { GqlContext } from "../graphql/gql-context.js";
import { Outfit } from "../outfits/models/outfit.model.js";
import { ByIdArgs } from "../outfits/outfits.args.js";
import { OutfitWear } from "./models/outfit-wear.model.js";
import { LogWearArgs, WearHistoryArgs } from "./wears.args.js";
import { WearsService } from "./wears.service.js";

@Resolver(() => OutfitWear)
@UseGuards(GqlAuthGuard)
export class WearsResolver {
  constructor(private readonly wears: WearsService) {}

  /**
   * query { wearHistory(limit: 10) { wornOn outfit { name } } }
   *
   * @param userId - the logged-in user
   * @param args - limit (default 20). The pipe turns LogWearArgs into the validated DTO.
   * @returns the most recent wears
   */
  @Query(() => [OutfitWear], { description: "The logged-in user's most recent wears" })
  wearHistory(
    @GqlUserId() userId: number,
    @Args(new ZodValidationPipe(WearHistorySchema)) args: WearHistoryArgs
  ) {
    return this.wears.history(userId, (args as WearHistoryDto).limit);
  }

  /**
   * mutation { logWear(outfitId: 3, wornOn: "2026-11-29", note: "Dinner") { id } }
   *
   * @param userId - the logged-in user
   * @param args - outfit id, optional day and note
   * @returns the new wear
   */
  @Mutation(() => OutfitWear, { description: "Log that an outfit was worn (default: today)" })
  logWear(@GqlUserId() userId: number, @Args(new ZodValidationPipe(LogWearSchema)) args: LogWearArgs) {
    return this.wears.log(userId, args as LogWearDto);
  }

  /**
   * mutation { removeWear(id: 12) { id } }
   *
   * @param userId - the logged-in user
   * @param args - the wear id
   * @returns the deleted wear
   */
  @Mutation(() => OutfitWear, { description: "Delete a logged wear" })
  removeWear(@GqlUserId() userId: number, @Args(new ZodValidationPipe(ByIdSchema)) args: ByIdArgs) {
    return this.wears.remove(userId, args.id);
  }

  /**
   * Field resolver: OutfitWear.outfit, batched by the outfitById DataLoader.
   *
   * @param wear - the parent wear
   * @param ctx - GraphQL context
   * @returns the outfit that was worn
   */
  @ResolveField(() => Outfit)
  outfit(@Parent() wear: OutfitWear, @Context() ctx: GqlContext) {
    return ctx.loaders.outfitById.load(wear.outfitId);
  }
}
