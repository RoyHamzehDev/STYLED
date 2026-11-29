import { UnauthorizedException } from "@nestjs/common";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

/**
 * Shared JWT check used by both JwtAuthGuard (REST) and GqlAuthGuard (GraphQL),
 * so the two APIs accept exactly the same tokens and return the same errors.
 *
 * @param header - the raw `Authorization` header ("Bearer <token>"), if any
 * @returns the logged-in user's id (the token's `sub` claim)
 * @throws UnauthorizedException "Missing token" | "Invalid or expired token" | "Invalid token"
 */
export function verifyBearerToken(header: string | undefined): number {
  // 1. Read the "Authorization: Bearer <token>" header
  if (!header?.startsWith("Bearer ")) {
    throw new UnauthorizedException("Missing token");
  }

  const token = header.slice("Bearer ".length);

  // 2. Verify the signature and expiry
  let payload: string | jwt.JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET);
  } catch {
    throw new UnauthorizedException("Invalid or expired token");
  }

  if (typeof payload === "string" || !payload.sub) {
    throw new UnauthorizedException("Invalid token");
  }

  return Number(payload.sub);
}
