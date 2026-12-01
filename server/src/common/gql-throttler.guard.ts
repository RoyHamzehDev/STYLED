import { Injectable, type ExecutionContext } from "@nestjs/common";
import { GqlExecutionContext, type GqlContextType } from "@nestjs/graphql";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { Request, Response } from "express";

/**
 * The global rate limit (ThrottlerGuard) for REST AND GraphQL. The stock guard reads the request
 * from the HTTP context, which doesn't exist for a GraphQL resolver; here it is taken from the
 * GraphQL context instead (our context holds `req`, see graphql.config.ts), so POST /graphql is
 * limited like any other request rather than crashing or being skipped.
 */
@Injectable()
export class GqlThrottlerGuard extends ThrottlerGuard {
  protected override getRequestResponse(context: ExecutionContext) {
    if (context.getType<GqlContextType>() === "graphql") {
      const { req } = GqlExecutionContext.create(context).getContext<{ req: Request }>();
      return { req: req as unknown as Record<string, unknown>, res: req.res as unknown as Record<string, unknown> };
    }
    const http = context.switchToHttp();
    return { req: http.getRequest<Request>() as unknown as Record<string, unknown>, res: http.getResponse<Response>() as unknown as Record<string, unknown> };
  }
}
