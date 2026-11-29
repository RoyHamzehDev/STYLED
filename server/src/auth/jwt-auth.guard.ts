import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { verifyBearerToken } from "./verify-token.js";

// A guard decides if a request may reach the route handler. It runs before pipes and the handler,
// so an invalid token stops the request before any validation or database work (same as requireAuth).
// Usage: @UseGuards(JwtAuthGuard) on a controller (all its routes) or on a single route.
@Injectable()
export class JwtAuthGuard implements CanActivate {
  /**
   * Lets the request through only with a valid token, and attaches the user id for @UserId().
   *
   * @param context - Nest's execution context for an HTTP request
   * @returns true when the token is valid (otherwise verifyBearerToken throws a 401)
   */
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    req.userId = verifyBearerToken(req.headers.authorization);
    return true;
  }
}
