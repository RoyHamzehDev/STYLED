import { Field, GraphQLISODateTime, Int, ObjectType } from "@nestjs/graphql";

// One logged wear. `outfit` is a field resolver in WearsResolver.
@ObjectType({ description: "A record that an outfit was worn on a given day" })
export class OutfitWear {
  @Field(() => Int)
  id!: number;

  @Field(() => Int)
  outfitId!: number;

  // The column is a DATE; we send "YYYY-MM-DD" instead of a midnight timestamp that would
  // show the wrong day once a client converts it to a local time zone
  @Field({ description: "Day worn, YYYY-MM-DD" })
  wornOn!: string;

  @Field(() => String, { nullable: true })
  note!: string | null;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;
}
