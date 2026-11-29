import { ArgsType, Field, Int } from "@nestjs/graphql";

// Schema-side description of the wear operations' arguments (rules: LogWearSchema / WearHistorySchema)

@ArgsType()
export class LogWearArgs {
  @Field(() => Int)
  outfitId!: number;

  @Field(() => String, { nullable: true, description: "Day worn, YYYY-MM-DD (default: today)" })
  wornOn?: string | null;

  @Field(() => String, { nullable: true })
  note?: string | null;
}

@ArgsType()
export class WearHistoryArgs {
  @Field(() => Int, { nullable: true, defaultValue: 20, description: "1 to 100" })
  limit?: number | null;
}
