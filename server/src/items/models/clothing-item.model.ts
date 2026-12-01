import { Field, GraphQLISODateTime, Int, ObjectType } from "@nestjs/graphql";
import { Category, Color, Season, Style } from "../../graphql/enums.js";

// Code-first: this class IS the GraphQL type. Each @Field becomes a field in schema.gql.
// userId is deliberately not exposed: every query is already scoped to the logged-in user.
@ObjectType({ description: "A piece of clothing in the user's wardrobe" })
export class ClothingItem {
  @Field(() => Int)
  id!: number;

  @Field()
  name!: string;

  @Field(() => Category)
  category!: Category;

  @Field(() => [Style])
  styles!: Style[];

  @Field(() => [Color])
  colors!: Color[];

  @Field(() => [Season])
  seasons!: Season[];

  @Field(() => String, { nullable: true, description: "Public photo URL; null = the item still needs a photo" })
  imageUrl!: string | null;

  @Field(() => Int, { description: "Days worn (kept up to date by a database trigger)" })
  wearCount!: number;

  @Field(() => GraphQLISODateTime, { nullable: true, description: "Last day worn, null if never" })
  lastWornAt!: Date | null;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;

  @Field(() => GraphQLISODateTime)
  updatedAt!: Date;
}
