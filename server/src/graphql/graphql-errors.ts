import { HttpException } from "@nestjs/common";
import { GraphQLError, type GraphQLFormattedError } from "graphql";
import { unwrapResolverError } from "@apollo/server/errors";
import { getDatabaseRuleMessage } from "../common/filters/database-errors.js";

export const INTERNAL_MESSAGE = "Something went wrong";

// HTTP status of a Nest exception → standard GraphQL error code (extensions.code)
function codeForStatus(status: number): string {
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT_FOUND";
  if (status >= 400 && status < 500) return "BAD_USER_INPUT";
  return "INTERNAL_SERVER_ERROR";
}

/**
 * Converts anything thrown in a resolver into a GraphQL error with a standard `extensions.code`,
 * reusing the same messages as REST:
 * - ZodValidationPipe → BAD_USER_INPUT with the field errors in `extensions.errors`
 * - UnauthorizedException → UNAUTHENTICATED, NotFoundException → NOT_FOUND
 * - trigger / CHECK / duplicate-wear errors → BAD_USER_INPUT (getDatabaseRuleMessage)
 * - anything else → INTERNAL_SERVER_ERROR without details (the real error is logged)
 *
 * @param exception - the thrown value
 * @returns the GraphQLError that Apollo puts in the response's `errors` array
 */
export function toGraphQLError(exception: unknown): GraphQLError {
  if (exception instanceof GraphQLError) return exception;

  if (exception instanceof HttpException) {
    const code = codeForStatus(exception.getStatus());
    const body = exception.getResponse();

    if (typeof body === "object" && body !== null && "errors" in body) {
      return new GraphQLError("Invalid input", { extensions: { code, errors: body.errors } });
    }
    if (code === "INTERNAL_SERVER_ERROR") {
      console.error(exception);
      return new GraphQLError(INTERNAL_MESSAGE, { extensions: { code } });
    }
    return new GraphQLError(exception.message, { extensions: { code } });
  }

  const ruleMessage = getDatabaseRuleMessage(exception);
  if (ruleMessage) {
    return new GraphQLError(ruleMessage, { extensions: { code: "BAD_USER_INPUT" } });
  }

  console.error(exception);
  return new GraphQLError(INTERNAL_MESSAGE, { extensions: { code: "INTERNAL_SERVER_ERROR" } });
}

/**
 * Apollo's last step before sending an error: a safety net for crashes that never reached our
 * exception filter (e.g. inside a DataLoader). Internal errors never show their real message.
 *
 * @param formatted - the error as Apollo would send it
 * @param error - the original error
 * @returns the error to send to the client
 */
export function formatGraphQLError(formatted: GraphQLFormattedError, error: unknown): GraphQLFormattedError {
  if (formatted.extensions?.code === "INTERNAL_SERVER_ERROR" && formatted.message !== INTERNAL_MESSAGE) {
    console.error(unwrapResolverError(error));
    return {
      message: INTERNAL_MESSAGE,
      ...(formatted.locations && { locations: formatted.locations }),
      ...(formatted.path && { path: formatted.path }),
      extensions: { code: "INTERNAL_SERVER_ERROR" },
    };
  }
  return formatted;
}
