import { ArgsType, Field, Int } from "@nestjs/graphql";

// Schema-side description of the arguments (rules: MyDailyLooksSchema / UpdateDailyLookSchema)

@ArgsType()
export class MyDailyLooksArgs {
  @Field(() => Int, { nullable: true, defaultValue: 20, description: "1 to 100" })
  limit?: number | null;
}

@ArgsType()
export class UpdateDailyLookArgs {
  @Field(() => Int)
  id!: number;

  @Field(() => String, { nullable: true, description: "At most 300 characters; null or empty clears it" })
  caption?: string | null;
}
