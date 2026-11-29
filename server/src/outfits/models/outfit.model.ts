import { Field, GraphQLISODateTime, Int, ObjectType } from "@nestjs/graphql";

// The Outfit GraphQL type. Its `items` and `wears` fields are not declared here:
// they come from @ResolveField methods in OutfitsResolver, so they are only loaded when a query asks for them.
@ObjectType({ description: "A saved combination of clothing items" })
export class Outfit {
  @Field(() => Int)
  id!: number;

  @Field()
  name!: string;

  @Field(() => String, { nullable: true })
  occasion!: string | null;

  @Field()
  isFavorite!: boolean;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;

  @Field(() => GraphQLISODateTime)
  updatedAt!: Date;
}
