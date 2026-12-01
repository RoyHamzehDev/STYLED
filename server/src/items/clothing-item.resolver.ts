import { Parent, ResolveField, Resolver } from "@nestjs/graphql";
import { ClothingItem } from "./models/clothing-item.model.js";

// Computed fields of the ClothingItem type. Items reach GraphQL nested inside other types
// (Outfit.items, DailyLook.items, unwornItems), so this resolver has no queries of its own.
@Resolver(() => ClothingItem)
export class ClothingItemResolver {
  /**
   * Field resolver: false for items created without a photo (e.g. from an outfit photo).
   *
   * @param item - the parent item
   * @returns true when the item has a photo
   */
  @ResolveField(() => Boolean, { description: "false = the item still needs a photo (imageUrl is null)" })
  hasPhoto(@Parent() item: ClothingItem): boolean {
    return item.imageUrl !== null;
  }
}
