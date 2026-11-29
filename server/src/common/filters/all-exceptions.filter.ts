import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { GqlContextType } from "@nestjs/graphql";
import type { Request, Response } from "express";
import { toGraphQLError } from "../../graphql/graphql-errors.js";
import { getDatabaseRuleMessage } from "./database-errors.js";

// Global exception filter: every error thrown anywhere (controllers, resolvers, services, guards, pipes)
// ends up here. REST gets the same JSON bodies the Express version sent; GraphQL gets a GraphQLError.
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    // GraphQL: there is no response to write to (Apollo builds it). Returning a GraphQLError
    // puts it in the response's `errors` array with a standard extensions.code.
    if (host.getType<GqlContextType>() === "graphql") {
      return toGraphQLError(exception);
    }

    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();

      // Express only sets req.route when a route matched, so a 404 without it is an unknown URL
      // (Nest's built-in "Cannot GET /x"). A NotFoundException thrown by a service has req.route.
      if (status === 404 && !req.route) {
        res.status(404).json({ message: "Route not found" });
        return;
      }

      // Validation errors (thrown by ZodValidationPipe) keep their { errors: [...] } shape
      const body = exception.getResponse();
      if (typeof body === "object" && body !== null && "errors" in body) {
        res.status(status).json({ errors: body.errors });
        return;
      }

      res.status(status).json({ message: exception.message });
      return;
    }

    // A business rule enforced by the database (trigger or CHECK constraint) was broken:
    // that is the client's fault, so 400 with a friendly message instead of a 500
    const ruleMessage = getDatabaseRuleMessage(exception);
    if (ruleMessage) {
      res.status(400).json({ message: ruleMessage });
      return;
    }

    // Anything else is a bug or a crash: log it, but never leak details to the client
    console.error(exception);
    res.status(500).json({ message: "Something went wrong" });
  }
}
