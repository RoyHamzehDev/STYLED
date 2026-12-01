import { applyDecorators } from "@nestjs/common";
import { ApiBody, ApiConsumes, ApiParam, ApiResponse } from "@nestjs/swagger";
import { z } from "zod";

// Swagger helpers. Our request DTOs are the Zod schemas from @styled/shared, so the OpenAPI
// body schemas are GENERATED from them with Zod 4's z.toJSONSchema: no duplicate DTO classes,
// and the docs can't drift from the validation.

/**
 * Zod schema → JSON Schema for Swagger.
 * io "input": document what the client SENDS (before transforms/defaults);
 * unrepresentable "any": parts JSON Schema can't express (e.g. preprocess) become "any" instead of throwing.
 *
 * @param schema - a Zod schema from @styled/shared
 * @returns a JSON Schema object (without the $schema key, which OpenAPI doesn't use)
 */
export function toOpenApiSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  return jsonSchema;
}

/** @ApiBody from a shared Zod schema */
export function ApiZodBody(schema: z.ZodType, description?: string) {
  return ApiBody({ schema: toOpenApiSchema(schema), ...(description ? { description } : {}) });
}

/**
 * multipart/form-data with one image file plus optional text fields
 *
 * @param fileField - the file's field name ("image" or "photo")
 * @param fields - the other form fields (JSON arrays are sent as JSON strings)
 */
export function ApiImageUpload(fileField: string, fields: Record<string, { type: string; description?: string }> = {}, required: string[] = []) {
  return applyDecorators(
    ApiConsumes("multipart/form-data"),
    ApiBody({
      schema: {
        type: "object",
        required: [fileField, ...required],
        properties: {
          [fileField]: { type: "string", format: "binary", description: "JPEG, PNG or WebP, max 5 MB" },
          ...fields,
        },
      },
    }),
  );
}

/** :id path parameter (positive integer) */
export function ApiIdParam(what: string) {
  return ApiParam({ name: "id", type: Number, description: `The ${what}'s id` });
}

const ERROR_BODY = { type: "object", properties: { message: { type: "string" } } };
const VALIDATION_BODY = {
  type: "object",
  description: "Either { errors: [{ field, message }] } (validation) or { message }",
  properties: {
    errors: { type: "array", items: { type: "object", properties: { field: { type: "string" }, message: { type: "string" } } } },
    message: { type: "string" },
  },
};
const ERROR_TEXT: Record<400 | 401 | 404 | 409 | 429 | 503, string> = {
  400: "Invalid input",
  401: "Missing, invalid or expired token",
  404: "Not found (or not yours)",
  409: "Conflict",
  429: "Too many requests (Retry-After header says when to retry)",
  503: "Service not configured or unavailable",
};

/**
 * The error responses an endpoint can return, all with our error format.
 *
 * @param codes - e.g. 400, 401, 404
 */
export function ApiErrors(...codes: Array<400 | 401 | 404 | 409 | 429 | 503>) {
  return applyDecorators(
    ...codes.map((status) =>
      ApiResponse({ status, description: ERROR_TEXT[status], schema: status === 400 ? VALIDATION_BODY : ERROR_BODY }),
    ),
  );
}
