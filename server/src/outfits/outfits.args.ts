import { ArgsType, Field, Int } from "@nestjs/graphql";

// @ArgsType classes describe an operation's arguments for the generated schema
// (names, GraphQL types, nullability, defaults). The RULES live in the Zod schemas from
// @styled/shared, applied by ZodValidationPipe in the resolver.

@ArgsType()
export class ByIdArgs {
  @Field(() => Int)
  id!: number;
}

@ArgsType()
export class OutfitsArgs {
  @Field(() => Boolean, { nullable: true, description: "Only outfits marked as favorite" })
  favoritesOnly?: boolean | null;
}

@ArgsType()
export class SetFavoriteArgs {
  @Field(() => Int)
  outfitId!: number;

  @Field()
  isFavorite!: boolean;
}
