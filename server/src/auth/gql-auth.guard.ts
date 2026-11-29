import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { GqlExecutionContext } from "@nestjs/graphql";
import type { GqlContext } from "../graphql/gql-context.js";
import { verifyBearerToken } from "./verify-token.js";

// The GraphQL twin of JwtAuthGuard. A GraphQL resolver has no (req, res) arguments of its own:
// the Express request lives in the GraphQL *context*, so we fetch it from there instead of switchToHttp().
// Usage: @UseGuards(GqlAuthGuard) on a resolver class (every query/mutation in it).
@Injectable()
export class GqlAuthGuard implements CanActivate {
  /**
   * Lets the operation run only with a valid token, and attaches the user id for @GqlUserId().
   *
   * @param context - Nest's execution context for a GraphQL operation
   * @returns true when the token is valid (otherwise verifyBearerToken throws → UNAUTHENTICATED)
   */
  canActivate(context: ExecutionContext): boolean {
    const { req } = GqlExecutionContext.create(context).getContext<GqlContext>();
    req.userId = verifyBearerToken(req.headers.authorization);
    return true;
  }
}
