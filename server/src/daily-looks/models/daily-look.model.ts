import { Field, Float, GraphQLISODateTime, Int, ObjectType } from "@nestjs/graphql";
import { PostVisibility } from "../../graphql/enums.js";
import { ClothingItem } from "../../items/models/clothing-item.model.js";

// A Daily Look (OutfitPost). `imageUrl`, `outfit`, `wear` and `items` are field resolvers in
// DailyLooksResolver. The Cloudinary public id is deliberately not a field.
@ObjectType({ description: "An outfit-of-the-day selfie (private for now)" })
export class DailyLook {
  @Field(() => Int)
  id!: number;

  @Field(() => String, { nullable: true })
  caption!: string | null;

  @Field({ description: "Day of the look, YYYY-MM-DD" })
  postedOn!: string;

  @Field(() => PostVisibility, { description: "Always PRIVATE until social features exist" })
  visibility!: PostVisibility;

  @Field(() => Int)
  outfitId!: number;

  @Field(() => Int)
  wearId!: number;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;

  @Field(() => GraphQLISODateTime)
  updatedAt!: Date;
}

@ObjectType({ description: "A wardrobe item that appears in a Daily Look" })
export class DailyLookItem {
  @Field(() => Float, { description: "How sure the AI was, 0 to 1 (1 = added by the user)" })
  confidence!: number;

  @Field(() => ClothingItem)
  item!: ClothingItem;
}
