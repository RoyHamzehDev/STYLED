import type { Request } from "express";
import type { Loaders } from "./loaders.js";

// The GraphQL "context": one object created per HTTP request and shared by every resolver of that request.
// - req: the Express request (GqlAuthGuard reads the Authorization header and stores req.userId)
// - loaders: fresh DataLoaders for this request only, so cached rows never leak between users
export interface GqlContext {
  req: Request;
  loaders: Loaders;
}
