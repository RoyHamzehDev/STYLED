import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { GqlExecutionContext } from "@nestjs/graphql";
import type { GqlContext } from "../graphql/gql-context.js";

// `@GqlUserId() userId: number` in a resolver: the id that GqlAuthGuard put on the request.
// Same idea as @UserId() for REST, but read from the GraphQL context. Only use it behind GqlAuthGuard.
export const GqlUserId = createParamDecorator((_data: unknown, context: ExecutionContext): number => {
  return GqlExecutionContext.create(context).getContext<GqlContext>().req.userId!;
});
