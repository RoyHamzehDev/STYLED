import { fileURLToPath } from "node:url";
import { ApolloDriver, type ApolloDriverConfig } from "@nestjs/apollo";
import { GraphQLModule } from "@nestjs/graphql";
import { ApolloServerPluginLandingPageLocalDefault } from "@apollo/server/plugin/landingPage/default";
import { ApolloServerPluginLandingPageDisabled } from "@apollo/server/plugin/disabled";
import type { Request } from "express";
import { env } from "../config/env.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { depthLimit } from "./depth-limit.rule.js";
import type { GqlContext } from "./gql-context.js";
import { formatGraphQLError } from "./graphql-errors.js";
import { createLoaders } from "./loaders.js";

// Sandbox + introspection: always in development, in production only when GRAPHQL_PLAYGROUND=true
const exposeSchema = !env.IS_PRODUCTION || env.GRAPHQL_PLAYGROUND;

// This file runs from dist/src/graphql/, so ../../../src/schema.gql is server/src/schema.gql
const schemaFile = fileURLToPath(new URL("../../../src/schema.gql", import.meta.url));

/**
 * The GraphQL endpoint (/graphql), Apollo Server through Nest's Apollo driver, code-first:
 * the schema is generated from the @ObjectType / @Resolver classes. forRootAsync lets the
 * factory receive PrismaService, which the per-request DataLoaders need.
 */
export const GraphqlModule = GraphQLModule.forRootAsync<ApolloDriverConfig>({
  driver: ApolloDriver,
  inject: [PrismaService],
  useFactory: (prisma: PrismaService): ApolloDriverConfig => ({
    path: "/graphql",
    // Development writes server/src/schema.gql (committed: it documents the API);
    // production keeps the schema in memory instead of writing files on the server
    autoSchemaFile: env.IS_PRODUCTION ? true : schemaFile,
    sortSchema: true,

    // Apollo Sandbox instead of Nest's built-in GraphiQL (the old Playground was removed in @nestjs/graphql 14)
    graphiql: false,
    introspection: exposeSchema,
    plugins: [exposeSchema ? ApolloServerPluginLandingPageLocalDefault() : ApolloServerPluginLandingPageDisabled()],

    // Runs once per request: the Express request (for auth) + fresh DataLoaders (for batching)
    context: ({ req }: { req: Request }): GqlContext => ({ req, loaders: createLoaders(prisma) }),

    // Errors: never send stack traces; our exception filter also runs for field resolvers
    includeStacktraceInErrorResponses: false,
    fieldResolverEnhancers: ["filters"],
    formatError: formatGraphQLError,

    // Reject very deep queries before executing them
    validationRules: [depthLimit(6)],
  }),
});
