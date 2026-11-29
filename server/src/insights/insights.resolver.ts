import { UseGuards } from "@nestjs/common";
import { Query, Resolver } from "@nestjs/graphql";
import { GqlAuthGuard } from "../auth/gql-auth.guard.js";
import { GqlUserId } from "../auth/gql-user-id.decorator.js";
import { ClothingItem } from "../items/models/clothing-item.model.js";
import { InsightsService } from "./insights.service.js";
import { WardrobeStats } from "./models/wardrobe-stats.model.js";

@Resolver()
@UseGuards(GqlAuthGuard)
export class InsightsResolver {
  constructor(private readonly insights: InsightsService) {}

  /**
   * query { wardrobeStats { totalItems tops totalWears } }
   *
   * @param userId - the logged-in user
   * @returns the user's wardrobe numbers
   */
  @Query(() => WardrobeStats, { description: "Wardrobe numbers for the logged-in user" })
  wardrobeStats(@GqlUserId() userId: number) {
    return this.insights.wardrobeStats(userId);
  }

  /**
   * query { unwornItems { name category } }
   *
   * @param userId - the logged-in user
   * @returns items never worn
   */
  @Query(() => [ClothingItem], { description: "Items the logged-in user has never worn" })
  unwornItems(@GqlUserId() userId: number) {
    return this.insights.unwornItems(userId);
  }
}
