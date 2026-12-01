import { UseGuards } from "@nestjs/common";
import { Args, Context, Mutation, Parent, Query, ResolveField, Resolver } from "@nestjs/graphql";
import { ByIdSchema, OutfitsFilterSchema, SetFavoriteSchema } from "@styled/shared";
import { GqlAuthGuard } from "../auth/gql-auth.guard.js";
import { GqlUserId } from "../auth/gql-user-id.decorator.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import type { GqlContext } from "../graphql/gql-context.js";
import { ClothingItem } from "../items/models/clothing-item.model.js";
import { OutfitWear } from "../wears/models/outfit-wear.model.js";
import { ByIdArgs, OutfitsArgs, SetFavoriteArgs } from "./outfits.args.js";
import { Outfit } from "./models/outfit.model.js";
import { OutfitsService } from "./outfits.service.js";
import { PRIVATE_URL_TTL_SECONDS, UploadsService } from "../uploads/uploads.service.js";

// An outfit as the resolvers pass it around: a database row (list / findOwned / DataLoaders) with
// the private coverImagePublicId, or a REST-shaped response (OutfitsService.update) that already
// carries its items and a signed coverImageUrl
type OutfitParent = Outfit & { items?: ClothingItem[]; coverImagePublicId?: string | null; coverImageUrl?: string | null };

// A resolver is the GraphQL counterpart of a controller: it maps operations of the schema to methods.
// Thin on purpose: validation in pipes, logic and ownership checks in OutfitsService.
@Resolver(() => Outfit)
@UseGuards(GqlAuthGuard)
export class OutfitsResolver {
  constructor(
    private readonly outfitsService: OutfitsService,
    private readonly uploads: UploadsService
  ) {}

  /**
   * query { outfits(favoritesOnly: true) { ... } }
   *
   * @param userId - the logged-in user
   * @param args - optional favoritesOnly filter
   * @returns the user's outfits, newest first
   */
  @Query(() => [Outfit], { description: "The logged-in user's outfits, newest first" })
  outfits(@GqlUserId() userId: number, @Args(new ZodValidationPipe(OutfitsFilterSchema)) args: OutfitsArgs) {
    return this.outfitsService.list(userId, args.favoritesOnly);
  }

  /**
   * query { outfit(id: 3) { ... } }
   *
   * @param userId - the logged-in user
   * @param args - the outfit id
   * @returns the outfit (NOT_FOUND if missing or another user's)
   */
  @Query(() => Outfit, { description: "One of the logged-in user's outfits" })
  outfit(@GqlUserId() userId: number, @Args(new ZodValidationPipe(ByIdSchema)) args: ByIdArgs) {
    return this.outfitsService.findOwned(userId, args.id);
  }

  /**
   * mutation { setFavorite(outfitId: 3, isFavorite: true) { ... } }
   * Reuses the REST update logic (ownership check included).
   *
   * @param userId - the logged-in user
   * @param args - outfit id and the new favorite flag
   * @returns the updated outfit
   */
  @Mutation(() => Outfit, { description: "Mark or unmark an outfit as favorite" })
  setFavorite(@GqlUserId() userId: number, @Args(new ZodValidationPipe(SetFavoriteSchema)) args: SetFavoriteArgs) {
    return this.outfitsService.update(userId, args.outfitId, { isFavorite: args.isFavorite });
  }

  /**
   * Field resolver: Outfit.items, run once per outfit in the result, batched by the DataLoader.
   *
   * @param outfit - the parent outfit
   * @param ctx - GraphQL context (holds this request's loaders)
   * @returns the outfit's clothing items
   */
  @ResolveField(() => [ClothingItem])
  items(@Parent() outfit: OutfitParent, @Context() ctx: GqlContext) {
    // Already loaded by the service (e.g. setFavorite)? Then no extra query at all.
    return outfit.items ?? ctx.loaders.itemsByOutfitId.load(outfit.id);
  }

  /**
   * Field resolver: Outfit.wears (newest first), batched by the DataLoader.
   *
   * @param outfit - the parent outfit
   * @param ctx - GraphQL context
   * @returns the outfit's logged wears
   */
  @ResolveField(() => [OutfitWear])
  wears(@Parent() outfit: OutfitParent, @Context() ctx: GqlContext) {
    return ctx.loaders.wearsByOutfitId.load(outfit.id);
  }

  /**
   * Field resolver: Outfit.coverImageUrl, a signed link to the private cover photo, valid for
   * 15 minutes (signing is a local computation, no network call). The public id itself is never exposed.
   *
   * @param outfit - the parent outfit
   * @returns a temporary HTTPS URL, or null when the outfit has no cover
   */
  @ResolveField(() => String, {
    nullable: true,
    description: `Signed link to the private cover photo, expires after ${PRIVATE_URL_TTL_SECONDS / 60} minutes; null = no cover`,
  })
  coverImageUrl(@Parent() outfit: OutfitParent): string | null {
    if (outfit.coverImageUrl !== undefined) return outfit.coverImageUrl; // already signed by the service
    return outfit.coverImagePublicId ? this.uploads.privateImageUrl(outfit.coverImagePublicId) : null;
  }
}
