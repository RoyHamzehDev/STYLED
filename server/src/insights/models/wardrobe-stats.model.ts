import { Field, Int, ObjectType } from "@nestjs/graphql";

// Mirrors one row of the "WardrobeStats" database view (without userId: it is always the logged-in user)
@ObjectType({ description: "Wardrobe numbers for the logged-in user (from the WardrobeStats view)" })
export class WardrobeStats {
  @Field(() => Int) totalItems!: number;
  @Field(() => Int) tops!: number;
  @Field(() => Int) bottoms!: number;
  @Field(() => Int) dresses!: number;
  @Field(() => Int) outerwear!: number;
  @Field(() => Int) footwear!: number;
  @Field(() => Int) accessories!: number;
  @Field(() => Int) other!: number;
  @Field(() => Int) totalOutfits!: number;
  @Field(() => Int) favoriteOutfits!: number;
  @Field(() => Int) totalWears!: number;
  @Field(() => Int, { description: "Items created without a photo that still need one" }) itemsWithoutPhoto!: number;
}
