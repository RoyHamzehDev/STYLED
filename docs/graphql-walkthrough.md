# GraphQL step walkthrough

The GraphQL API added to the NestJS backend (code-first, Apollo Server), next to the unchanged REST API.

The changes follow the path a request takes:

1. Packages and environment
2. Shared Zod schemas
3. Authentication
4. The `graphql/` setup folder
5. Error handling
6. GraphQL types (models)
7. Arguments
8. Services
9. Resolvers
10. Modules
11. Database migration
12. Generated schema and examples

Each item has the code (long JSDoc comments shortened to keep it readable), **What & why**, an **Example**, and **Differs from typical** where it applies.

---

## 1. Packages and environment

### 1.1 Packages (`server/package.json`)
```
@nestjs/graphql@^14.2.2   @nestjs/apollo@^14.2.2   @apollo/server@^5.5.2
@as-integrations/express5@^1.1.2   graphql@^16.11.0   dataloader@^2.2.3
```
**What & why**
- `@nestjs/graphql`: Nest's GraphQL integration (decorators like `@Resolver`, `@Query`, `@ObjectType`).
- `@nestjs/apollo`: the "driver" that plugs Apollo Server into Nest.
- `@apollo/server`: the GraphQL server itself. It parses, validates and executes queries.
- `@as-integrations/express5`: connects Apollo Server 5 to Express 5, which is our HTTP layer.
- `graphql`: the reference implementation of the language. All the other packages build on it.
- `dataloader`: batches database lookups (section 4.4).

**Differs from typical:** the latest `graphql` is 17, but Apollo Server 5 requires ^16.11, so I picked 16. Most tutorials still show the old GraphQL Playground; v14 of `@nestjs/graphql` removed it.

### 1.2 `server/src/config/env.ts`
```ts
  // Render (and most hosts) set NODE_ENV=production; locally it is usually unset
  IS_PRODUCTION: process.env.NODE_ENV === "production",
  // Optional: "true" turns on the Apollo Sandbox and introspection in production (always on in development)
  GRAPHQL_PLAYGROUND: process.env.GRAPHQL_PLAYGROUND === "true",
```
**What & why:** two flags that decide whether the schema is visible.
- **Introspection** is the ability to ask the API to describe itself. The Sandbox needs it to offer autocomplete.
- In development it's always useful.
- In production it would show anyone the full map of the API, so it stays off unless you explicitly set `GRAPHQL_PLAYGROUND=true`.

**Example:** on Render with `NODE_ENV=production`, a `{ __schema { ... } }` query gets "GraphQL introspection is not allowed". Add `GRAPHQL_PLAYGROUND=true` before the demo and it works again.

---

## 2. Shared Zod schemas: `shared/src/schemas/wear.ts`

```ts
const Id = z.number().int().positive("Must be a positive id");

// "2026-11-29": the right shape AND a real calendar day (rejects 2026-02-30)
const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, "Not a real date");

export const ByIdSchema = z.object({ id: Id });

export const OutfitsFilterSchema = z.object({
  favoritesOnly: z.boolean().nullish(),
});

export const SetFavoriteSchema = z.object({
  outfitId: Id,
  isFavorite: z.boolean(),
});

export const LogWearSchema = z.object({
  outfitId: Id,
  wornOn: IsoDate.nullish(),
  note: z
    .string()
    .trim()
    .max(200, "Note must be at most 200 characters")
    .nullish()
    .transform((note) => note || null), // "" and "   " are stored as no note
});

export const WearHistorySchema = z.object({
  limit: z
    .number()
    .int()
    .min(1, "Limit must be at least 1")
    .max(100, "Limit must be at most 100")
    .nullish()
    .transform((limit) => limit ?? 20),
});
```
Plus the exported types (`LogWearDto`, `WearHistoryDto`, ...) and `export * from "./schemas/wear.js";` in `shared/src/index.ts`.

**What & why**
- GraphQL already checks **types**: `outfitId` must be an `Int`, `wornOn` a `String`.
- Zod checks **rules** that types can't express: ids must be positive, dates must be real calendar days, notes have a maximum length, and limits stay between 1 and 100.
- The schemas live in `@styled/shared` (project rule: never duplicate schemas), so the frontend can use the same ones in its forms later.

**Example:** `logWear(outfitId: 3, wornOn: "2026-02-30")`. GraphQL is happy (it's a string), but Zod rejects it with `"Not a real date"`.

**Details worth explaining**
- **The date check.** JavaScript "fixes" invalid dates: `new Date("2026-02-30")` silently becomes March 2nd. So the refine parses the date and checks that it converts back to exactly the same string.
- **`.nullish()` instead of `.optional()`.** In GraphQL, a client can leave an argument out *or* send `null`. `.nullish()` accepts both.
- **`.transform(...)`.** The pipe hands the resolver the *transformed* value: a trimmed note (or `null` if it was only spaces), and `limit` defaulting to 20.
- **The future-date rule is not here.** Only the database reliably knows what "today" is, so that rule stays in the CHECK constraint.

---

## 3. Authentication

### 3.1 New `server/src/auth/verify-token.ts`
```ts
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
```
**What & why:** this is the token check that used to live inside `JwtAuthGuard`, moved into one plain function. REST and GraphQL now accept exactly the same tokens and fail with exactly the same messages. Without this, there would be two copies of security code that could drift apart.

**Differs from typical:** many projects copy the JWT logic into each guard, or bring in Passport.js. One small shared function is easier to explain and to test.

### 3.2 `server/src/auth/jwt-auth.guard.ts` (REST, simplified)
```ts
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    req.userId = verifyBearerToken(req.headers.authorization);
    return true;
  }
```
**What & why:** same behaviour as before, now delegating to the shared function. The 54 REST checks that came back identical prove nothing changed.

### 3.3 New `server/src/auth/gql-auth.guard.ts`
```ts
@Injectable()
export class GqlAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { req } = GqlExecutionContext.create(context).getContext<GqlContext>();
    req.userId = verifyBearerToken(req.headers.authorization);
    return true;
  }
}
```
**What & why**
- A REST handler receives the HTTP request directly. A GraphQL resolver doesn't: its arguments are `(parent, args, context, info)`, and the request lives in the **context** (section 4.2).
- `GqlExecutionContext.create(context)` converts Nest's generic context into the GraphQL view, so the guard can read `req` from there.
- Everything after that is identical to REST.

**Example:** a query with no `Authorization` header makes `verifyBearerToken` throw `UnauthorizedException("Missing token")`. The filter turns it into `{ "message": "Missing token", "extensions": { "code": "UNAUTHENTICATED" } }`.

### 3.4 New `server/src/auth/gql-user-id.decorator.ts`
```ts
export const GqlUserId = createParamDecorator((_data: unknown, context: ExecutionContext): number => {
  return GqlExecutionContext.create(context).getContext<GqlContext>().req.userId!;
});
```
**What & why:** the GraphQL twin of `@UserId()`. A resolver writes `@GqlUserId() userId: number` and receives the id the guard stored. Every service call takes this `userId`, which is what scopes all data to the logged-in user.

---

## 4. The `graphql/` folder (shared setup)

### 4.1 `graphql.config.ts`: the GraphQL server configuration
```ts
const exposeSchema = !env.IS_PRODUCTION || env.GRAPHQL_PLAYGROUND;
const schemaFile = fileURLToPath(new URL("../../../src/schema.gql", import.meta.url));

export const GraphqlModule = GraphQLModule.forRootAsync<ApolloDriverConfig>({
  driver: ApolloDriver,
  inject: [PrismaService],
  useFactory: (prisma: PrismaService): ApolloDriverConfig => ({
    path: "/graphql",
    autoSchemaFile: env.IS_PRODUCTION ? true : schemaFile,
    sortSchema: true,

    graphiql: false,
    introspection: exposeSchema,
    plugins: [exposeSchema ? ApolloServerPluginLandingPageLocalDefault() : ApolloServerPluginLandingPageDisabled()],

    context: ({ req }: { req: Request }): GqlContext => ({ req, loaders: createLoaders(prisma) }),

    includeStacktraceInErrorResponses: false,
    fieldResolverEnhancers: ["filters"],
    formatError: formatGraphQLError,

    validationRules: [depthLimit(6)],
  }),
});
```
**What & why, line by line**
- **`forRootAsync` + `inject: [PrismaService]`.** The context function needs Prisma to build DataLoaders. The plain `forRoot` can't receive injected services; the async version passes them to `useFactory`.
- **`path: "/graphql"`.** One endpoint for every GraphQL operation. REST has one URL per resource; GraphQL has one URL for everything.
- **`autoSchemaFile`.**
  - In development it writes `server/src/schema.gql`.
  - In production `true` keeps the schema in memory, so the server never writes files on Render.
  - The path is computed from the compiled file's location (`import.meta.url`), not from the folder you start Node in, so it lands in the right place however the server is started.
- **`sortSchema: true`.** Alphabetical order, so the generated file only changes when the API really changes. That makes it readable in git diffs.
- **`graphiql: false` + the landing-page plugins.** Use the Apollo Sandbox instead of Nest's built-in GraphiQL, or turn the page off completely in production.
- **`introspection`.** See section 1.2.
- **`context`.** Runs once per HTTP request (section 4.2).
- **`includeStacktraceInErrorResponses: false`.** Never send stack traces to clients, even in development.
- **`fieldResolverEnhancers: ["filters"]`.** By default Nest does *not* run exception filters on field resolvers (like `Outfit.items`) to save time. Turning filters on makes their errors use our standard format too.
- **`formatError`.** The last safety net (section 5.2).
- **`validationRules: [depthLimit(6)]`.** Extra checks run on the query before it executes (section 4.5).

**Example:** you open `http://localhost:4000/graphql` in a browser and Apollo serves the Sandbox page. A POST from the client to the same URL runs the query.

### 4.2 `gql-context.ts`: the context
```ts
export interface GqlContext {
  req: Request;
  loaders: Loaders;
}
```
**What & why:** the **context** is one object created per HTTP request and shared by every resolver in that request. Ours carries two things:
- `req`: the Express request. The guard reads the token from it and stores `userId` on it.
- `loaders`: a fresh set of DataLoaders.

**Example:** a single request asking for `outfits { items }` and `wearHistory { outfit }` uses the same `loaders`, so if both need outfit 3, it's fetched only once.

### 4.3 `enums.ts`: registering the enums
```ts
registerEnumType(Category, { name: "Category", description: "Kind of clothing item" });
registerEnumType(Style, { name: "Style" });
registerEnumType(Color, { name: "Color" });
registerEnumType(Season, { name: "Season" });
```
**What & why**
- In code-first, a TypeScript enum (or plain object) only becomes a GraphQL enum after it's registered.
- I register **Prisma's generated enums**, the same source as the database, so the GraphQL values can never disagree with what Postgres accepts.
- The result in `schema.gql` is `enum Category { ACCESSORIES BOTTOM DRESS ... }`, and GraphQL rejects any other value before our code runs.

### 4.4 `loaders.ts`: DataLoaders (the N+1 fix)
```ts
function groupBy<Row>(keys: readonly number[], rows: Row[], keyOf: (row: Row) => number): Row[][] {
  const groups = new Map<number, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return keys.map((key) => groups.get(key) ?? []);
}

export function createLoaders(prisma: PrismaService) {
  return {
    itemsByOutfitId: new DataLoader<number, ClothingItem[]>(async (outfitIds) => {
      const links = await prisma.outfitClothingItem.findMany({
        where: { outfitId: { in: [...outfitIds] } },
        include: { clothingItem: true },
        orderBy: { clothingItemId: "asc" },
      });
      return groupBy(outfitIds, links, (link) => link.outfitId).map((group) =>
        group.map((link) => link.clothingItem)
      );
    }),

    wearsByOutfitId: new DataLoader<number, ReturnType<typeof toOutfitWear>[]>(async (outfitIds) => {
      const wears = await prisma.outfitWear.findMany({
        where: { outfitId: { in: [...outfitIds] } },
        orderBy: [{ wornOn: "desc" }, { id: "desc" }],
      });
      return groupBy(outfitIds, wears.map(toOutfitWear), (wear) => wear.outfitId);
    }),

    outfitById: new DataLoader<number, Outfit | null>(async (outfitIds) => {
      const outfits = await prisma.outfit.findMany({ where: { id: { in: [...outfitIds] } } });
      return groupBy(outfitIds, outfits, (outfit) => outfit.id).map((group) => group[0] ?? null);
    }),
  };
}
```
**What & why**
- **The N+1 problem.**
  - `outfits { items { name } }` first loads the outfits (1 query).
  - GraphQL then runs the `items` field resolver once *per outfit*. A naive resolver runs one query each, so 50 outfits means 1 + 50 queries.
  - That's "N+1".
- **How DataLoader fixes it.**
  - Each `items` resolver calls `loader.load(outfitId)`, which doesn't query right away.
  - DataLoader waits until the current batch of resolvers has made its calls, collects all the ids, and calls our batch function *once*: `WHERE outfitId IN (1, 2, ..., 50)`.
  - It also caches: loading the same id twice in one request costs nothing.
- **`groupBy`.** DataLoader requires the results in the same order as the keys: `result[i]` must belong to `keys[i]`. The database returns rows in any order, so we group them by key and build an array that follows the key order. An outfit with no wears gets `[]`.
- **Security.** The loaders take ids that come from rows already filtered to the logged-in user, so they can't reach anyone else's data.

**Example (measured):** `{ outfits { name items { name } wears { wornOn } } }` for 5 outfits took **4 SQL statements**: outfits, join table, items, wears. Without loaders it would have been 1 + 5×2 + 5 = **16**, and that grows with every outfit.

**Differs from typical**
- **Created in the context, not as Nest providers.** The common alternative is a request-scoped Nest provider (`Scope.REQUEST`). That forces Nest to rebuild every resolver and service that depends on it for each request. Creating the loaders in the context function gives the same "fresh per request" behaviour without that cost.
- **One file, not one per feature.** I kept all loaders together because they're the data-fetching layer for GraphQL as a whole.

### 4.5 `depth-limit.rule.ts`: limiting query depth
```ts
export function depthLimit(maxDepth: number): ValidationRule {
  return (context) => {
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const definition of context.getDocument().definitions) {
      if (definition.kind === Kind.FRAGMENT_DEFINITION) fragments.set(definition.name.value, definition);
    }

    function depthOf(selectionSet: SelectionSetNode, seen: Set<string>): number {
      let deepest = 0;
      for (const selection of selectionSet.selections) {
        let depth = 0;
        if (selection.kind === Kind.FIELD) {
          if (selection.name.value.startsWith("__")) continue;
          depth = 1 + (selection.selectionSet ? depthOf(selection.selectionSet, seen) : 0);
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          depth = depthOf(selection.selectionSet, seen);
        } else {
          const name = selection.name.value;
          const fragment = fragments.get(name);
          if (fragment && !seen.has(name)) depth = depthOf(fragment.selectionSet, new Set(seen).add(name));
        }
        deepest = Math.max(deepest, depth);
      }
      return deepest;
    }

    return {
      OperationDefinition(node) {
        const depth = depthOf(node.selectionSet, new Set());
        if (depth > maxDepth) {
          context.reportError(
            new GraphQLError(`Query is too deep: ${depth} levels, the maximum is ${maxDepth}`, {
              nodes: [node as ASTNode],
            })
          );
        }
      },
    };
  };
}
```
**What & why**
- Our types form a loop: `Outfit.wears → OutfitWear.outfit → Outfit.wears → ...`. A client could nest that 50 levels deep and make the server do enormous work from a tiny request (a denial-of-service risk).
- A **validation rule** runs after the query is parsed and *before* any resolver or database call. This one walks the query tree and counts how deeply the fields nest.
- **Fields** add 1. **Inline fragments** (`... on Outfit { }`) add nothing; they're only a grouping.
- **Named fragments** (`...F`) are followed, so nobody can hide depth inside one. The `seen` set prevents infinite recursion on a fragment that includes itself.
- **`__schema` / `__type` are skipped.** The Sandbox's own introspection query is deep by design, and it would otherwise be blocked.

**Example:** `outfits → wears → outfit → wears → outfit → wears → id` is 7 levels. Apollo answers HTTP 400 with "Query is too deep: 7 levels, the maximum is 6", even without a token, because nothing runs.

**Differs from typical:** most projects install `graphql-depth-limit`. That package's last release was in 2018, so I wrote the ~30 lines myself, which also makes it easy to explain. Apollo files every rejected query under `GRAPHQL_VALIDATION_FAILED`, so a custom error code here would be overwritten; I left it out.

---

## 5. Error handling

### 5.1 `graphql/graphql-errors.ts`: `toGraphQLError`
```ts
function codeForStatus(status: number): string {
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT_FOUND";
  if (status >= 400 && status < 500) return "BAD_USER_INPUT";
  return "INTERNAL_SERVER_ERROR";
}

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
```
**What & why**
- The services throw Nest's HTTP exceptions: `NotFoundException`, `UnauthorizedException`, and `BadRequestException` from the Zod pipe. That's right for REST.
- GraphQL has no status codes per field. It uses an `errors` array with `extensions.code`, so this function translates the status into the standard Apollo code names.
- **Validation errors** keep their per-field list in `extensions.errors`, so a form can show the message next to the right input.
- **Database rule errors** (triggers, CHECKs, duplicate wear) reuse `getDatabaseRuleMessage` from the database step, with exactly the same messages as REST.
- **Anything unknown** is logged on the server and sent as "Something went wrong". The real message (which might contain a host name or SQL) never reaches the client.

**Example:** the same `NotFoundException("Outfit not found")` becomes `404 {"message":"Outfit not found"}` in REST and `{"message":"Outfit not found","extensions":{"code":"NOT_FOUND"}}` in GraphQL. The service code is identical; only the translation differs.

### 5.2 `graphql/graphql-errors.ts`: `formatGraphQLError` (safety net)
```ts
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
```
**What & why:** Apollo calls `formatError` on *every* error just before sending it. If an internal error ever reaches it with its real message (one that never passed through our filter, such as an error inside a DataLoader batch function), it's masked here. It keeps `path` and `locations` (which field and which line of the query failed), which are useful and not sensitive.

**Example (tested):** an internal message like `"TypeError ... at loaders.ts:42"` with a stack trace came out as just `"Something went wrong"`, with the path kept and the stack removed.

### 5.3 `common/filters/all-exceptions.filter.ts`
```ts
    // GraphQL: there is no response to write to (Apollo builds it). Returning a GraphQLError
    // puts it in the response's `errors` array with a standard extensions.code.
    if (host.getType<GqlContextType>() === "graphql") {
      return toGraphQLError(exception);
    }

    const http = host.switchToHttp();
    // ...unchanged REST handling
```
**What & why**
- The same global filter catches errors from controllers *and* resolvers.
- For REST it writes the JSON response itself (`res.status(...).json(...)`).
- For GraphQL it must not: Apollo builds the response, and a GraphQL request can partly succeed (some fields with data, others with errors). Writing to `res` directly would break that.
- So the filter checks `host.getType()` and, for GraphQL, *returns* the error for Apollo to place. Nest's docs describe the same approach: for GraphQL, return the error rather than writing to the response.

### 5.4 `common/filters/database-errors.ts`: duplicate wear
```ts
  // Unique violation (Prisma P2002). OutfitWear's only unique constraint besides its id
  // is (outfitId, wornOn): the same outfit logged twice on one day.
  if (exception.code === "P2002" && exception.meta?.modelName === "OutfitWear") {
    return "This outfit is already logged for that day";
  }
```
**What & why:** the unique index `(outfitId, wornOn)` from the database step rejects a second wear on the same day with Postgres error `23505`, which Prisma reports as `P2002`. The only unique constraint on `OutfitWear` besides its primary key is that one, so the model name is enough to recognise it.

**Example (tested):** two `logWear(outfitId: 35)` calls on the same day. The second gets `BAD_USER_INPUT: This outfit is already logged for that day`. REST would get the same message as a 400.

**Differs from typical:** the usual approach is to check "already logged?" with a SELECT before inserting. That has a race: two quick taps can both pass the check. Letting the database's unique index decide, then translating its error, is always correct.

---

## 6. GraphQL types (models)

### 6.1 `items/models/clothing-item.model.ts`
```ts
@ObjectType({ description: "A piece of clothing in the user's wardrobe" })
export class ClothingItem {
  @Field(() => Int)
  id!: number;

  @Field()
  name!: string;

  @Field(() => Category)
  category!: Category;

  @Field(() => [Style])
  styles!: Style[];

  @Field(() => [Color])
  colors!: Color[];

  @Field(() => [Season])
  seasons!: Season[];

  @Field()
  imageUrl!: string;

  @Field(() => Int, { description: "Days worn (kept up to date by a database trigger)" })
  wearCount!: number;

  @Field(() => GraphQLISODateTime, { nullable: true, description: "Last day worn, null if never" })
  lastWornAt!: Date | null;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;

  @Field(() => GraphQLISODateTime)
  updatedAt!: Date;
}
```
**What & why**
- In **code-first**, this class *is* the GraphQL type: `@ObjectType()` makes a type and each `@Field()` makes a field.
- `@Field(() => Int)` is required because TypeScript has only `number`. Without it, GraphQL would use `Float`.
- `nullable: true` means the field can be `null`; without it the field is non-null (`!`).
- `description` ends up as documentation in `schema.gql` and in the Sandbox.

**Differs from typical:** `userId` is deliberately *not* exposed. Every query is already limited to the logged-in user, so the field would be useless and would reveal internal ids.

### 6.2 `outfits/models/outfit.model.ts`
```ts
@ObjectType({ description: "A saved combination of clothing items" })
export class Outfit {
  @Field(() => Int) id!: number;
  @Field() name!: string;
  @Field(() => String, { nullable: true }) occasion!: string | null;
  @Field() isFavorite!: boolean;
  @Field(() => GraphQLISODateTime) createdAt!: Date;
  @Field(() => GraphQLISODateTime) updatedAt!: Date;
}
```
**What & why:** `items` and `wears` are **not** declared here. They're added by `@ResolveField` methods in `OutfitsResolver` (section 9.1), so they're only loaded when a query asks for them. `shareToken` isn't exposed yet; there's no sharing feature to use it.

### 6.3 `wears/models/outfit-wear.model.ts` and `wears/wear.mapper.ts`
```ts
@ObjectType({ description: "A record that an outfit was worn on a given day" })
export class OutfitWear {
  @Field(() => Int) id!: number;
  @Field(() => Int) outfitId!: number;
  @Field({ description: "Day worn, YYYY-MM-DD" }) wornOn!: string;
  @Field(() => String, { nullable: true }) note!: string | null;
  @Field(() => GraphQLISODateTime) createdAt!: Date;
}
```
```ts
export function toOutfitWear(row: OutfitWearRow): OutfitWear & { userId: number } {
  return { ...row, wornOn: row.wornOn.toISOString().slice(0, 10) };
}
```
**What & why**
- `wornOn` is a date-only column, but Prisma returns it as a JavaScript `Date` at midnight UTC.
- Sent as a timestamp (`2026-11-29T00:00:00.000Z`), a browser in a time zone behind UTC would show **November 28**.
- So the API sends the plain string `"2026-11-29"`, and the mapper converts every row in one place.

**Example:** you log a wear for 29 November and the response has `"wornOn": "2026-11-29"` for every user, in every time zone.

**Differs from typical:** many APIs return every date as a DateTime. Date-only values need a different shape, because a time-zone conversion can move them to another day.

### 6.4 `insights/models/wardrobe-stats.model.ts`
```ts
@ObjectType({ description: "Wardrobe numbers for the logged-in user (from the WardrobeStats view)" })
export class WardrobeStats {
  @Field(() => Int) totalItems!: number;
  @Field(() => Int) tops!: number;
  // ... bottoms, dresses, outerwear, footwear, accessories, other
  @Field(() => Int) totalOutfits!: number;
  @Field(() => Int) favoriteOutfits!: number;
  @Field(() => Int) totalWears!: number;
}
```
**What & why:** this mirrors the `WardrobeStats` view's columns (without `userId`). This is where the typed-column choice from the database step pays off: every number is an `Int!` that the client can rely on.

---

## 7. Arguments: `outfits/outfits.args.ts` and `wears/wears.args.ts`

```ts
@ArgsType()
export class ByIdArgs {
  @Field(() => Int)
  id!: number;
}

@ArgsType()
export class OutfitsArgs {
  @Field(() => Boolean, { nullable: true, description: "Only outfits marked as favorite" })
  favoritesOnly?: boolean | null;
}

@ArgsType()
export class SetFavoriteArgs {
  @Field(() => Int) outfitId!: number;
  @Field() isFavorite!: boolean;
}

@ArgsType()
export class LogWearArgs {
  @Field(() => Int) outfitId!: number;
  @Field(() => String, { nullable: true, description: "Day worn, YYYY-MM-DD (default: today)" })
  wornOn?: string | null;
  @Field(() => String, { nullable: true }) note?: string | null;
}

@ArgsType()
export class WearHistoryArgs {
  @Field(() => Int, { nullable: true, defaultValue: 20, description: "1 to 100" })
  limit?: number | null;
}
```
**What & why:** `@ArgsType` classes describe an operation's arguments *for the schema*: names, types, whether they're required, and defaults. For example they generate `logWear(outfitId: Int!, wornOn: String, note: String)` and `wearHistory(limit: Int = 20)`.

The two-step design:
1. **The `@ArgsType` class:** GraphQL checks types and required arguments before anything runs.
2. **The Zod schema in the pipe:** checks the business rules.

**Example:** `logWear` with no `outfitId` is rejected by GraphQL itself (`"argument outfitId of type Int! is required"`, HTTP 400), before our code runs.

---

## 8. Services

### 8.1 `outfits/outfits.service.ts`: `list()` and a public `findOwned()`
```ts
  list(userId: number, favoritesOnly?: boolean | null) {
    return this.prisma.outfit.findMany({
      where: { userId, ...(favoritesOnly ? { isFavorite: true } : {}) },
      orderBy: { createdAt: "desc" },
    });
  }
```
```ts
  async findOwned(userId: number, id: number) {   // was: private
    const outfit = await this.prisma.outfit.findFirst({ where: { id, userId } });
    if (!outfit) {
      throw new NotFoundException("Outfit not found");
    }
    return outfit;
  }
```
**What & why**
- **`list()`** loads outfits *without* their items. REST's `findAll` always includes items, because REST returns a fixed shape. In GraphQL, items come from the field resolver only when asked for, so `outfits { name }` costs exactly one query.
- **`findOwned()`** became public. It's the single ownership check, now shared by REST, `OutfitsResolver` and `WearsService`. `where: { id, userId }` means another user's outfit is "not found", exactly like REST's 404.

**Example:** `{ outfits { name } }` runs 1 SQL statement (measured). Asking for another user's outfit with `outfit(id)` gives `NOT_FOUND: Outfit not found`.

### 8.2 New `wears/wears.service.ts`
```ts
  async log(userId: number, { outfitId, wornOn, note }: LogWearDto) {
    await this.outfits.findOwned(userId, outfitId);

    const wear = await this.prisma.outfitWear.create({
      data: {
        outfitId,
        userId,
        note,
        // A DATE column: midnight UTC of that day. Left out = the column default CURRENT_DATE.
        ...(wornOn ? { wornOn: new Date(`${wornOn}T00:00:00Z`) } : {}),
      },
    });
    return toOutfitWear(wear);
  }

  async remove(userId: number, id: number) {
    const wear = await this.prisma.outfitWear.findFirst({ where: { id, userId } });
    if (!wear) {
      throw new NotFoundException("Wear not found");
    }

    await this.prisma.outfitWear.delete({ where: { id } });
    return toOutfitWear(wear);
  }

  async history(userId: number, limit: number) {
    const wears = await this.prisma.outfitWear.findMany({
      where: { userId },
      orderBy: [{ wornOn: "desc" }, { id: "desc" }],
      take: limit,
    });
    return wears.map(toOutfitWear);
  }
```
**What & why**
- **`log`**
  - First the ownership check (404 for another user's outfit), then the insert.
  - `wornOn` is only included if the client sent one; otherwise the database default `CURRENT_DATE` applies.
  - `T00:00:00Z` builds midnight *UTC*, so the stored day is exactly the requested day whatever the server's time zone.
- **`remove`** looks the wear up by `id` *and* `userId`, so you can only delete your own. It returns the deleted wear so the client can show what was removed.
- **`history`** returns the newest first, with `id` as a tie-breaker so the order is always stable.
- **This service never touches `wearCount` or `lastWornAt`.** The triggers from the database step recalculate them on every insert and delete. The service just records facts.

**Example (tested):**
1. Log a wear: Tee goes from 0 to 1.
2. Log one tomorrow (UTC) with another outfit: Tee 2, Boots 1.
3. Log a past date: Tee 3.
4. Remove tomorrow's wear: Tee 2, Boots back to 0 and null.

**Differs from typical:**
- Most apps would write `wearCount: { increment: 1 }` in the service. Keeping that logic in the database means the counts stay correct even for writes that don't go through this code.
- Ownership is checked twice: here (for the 404) and by the database trigger `ST003` as a backstop.

### 8.3 New `insights/insights.service.ts`
```ts
  async wardrobeStats(userId: number): Promise<WardrobeStats> {
    const [row] = await this.prisma.$queryRaw<(WardrobeStats & { userId: number })[]>`
      SELECT * FROM "WardrobeStats" WHERE "userId" = ${userId}
    `;
    if (!row) return EMPTY_STATS; // only if the user was deleted after logging in
    const { userId: _userId, ...stats } = row;
    return stats;
  }

  async unwornItems(userId: number) {
    // Enum arrays are cast to text[]: the pg driver only turns arrays of KNOWN types into JS arrays
    const rows = await this.prisma.$queryRaw<UnwornItemRow[]>`
      SELECT id, name, category::text AS category, styles::text[] AS styles, colors::text[] AS colors,
             seasons::text[] AS seasons, "imageUrl", "createdAt", "updatedAt"
      FROM "UnwornItems"
      WHERE "userId" = ${userId}
      ORDER BY "createdAt" DESC
    `;
    return rows.map((row) => ({ ...row, wearCount: 0, lastWornAt: null }));
  }
```
**What & why**
- Prisma has no model for our views, so these read them with `$queryRaw`.
- It's a **tagged template**: `${userId}` is sent as a query parameter (`$1`), never pasted into the SQL, so there's no SQL injection.
- The `<...>` type tells TypeScript what the rows look like.
- **The `::text[]` casts.**
  - The `pg` driver turns arrays into JS arrays only for types it knows. Our custom enum arrays would arrive as the raw text `"{CASUAL,FORMAL}"`.
  - Casting to `text[]` makes them real arrays.
- **`wearCount: 0, lastWornAt: null`.** The view doesn't select those columns, but the GraphQL `ClothingItem` type requires `wearCount`. For unworn items they're true by definition.

**Example:** `{ unwornItems { name styles } }` returns `[{"name":"Coat","styles":["CASUAL"]}]` with a real array. The test checked `Array.isArray`.

---

## 9. Resolvers

### 9.1 New `outfits/outfits.resolver.ts`
```ts
type OutfitParent = Outfit & { items?: ClothingItem[] };

@Resolver(() => Outfit)
@UseGuards(GqlAuthGuard)
export class OutfitsResolver {
  constructor(private readonly outfitsService: OutfitsService) {}

  @Query(() => [Outfit], { description: "The logged-in user's outfits, newest first" })
  outfits(@GqlUserId() userId: number, @Args(new ZodValidationPipe(OutfitsFilterSchema)) args: OutfitsArgs) {
    return this.outfitsService.list(userId, args.favoritesOnly);
  }

  @Query(() => Outfit, { description: "One of the logged-in user's outfits" })
  outfit(@GqlUserId() userId: number, @Args(new ZodValidationPipe(ByIdSchema)) args: ByIdArgs) {
    return this.outfitsService.findOwned(userId, args.id);
  }

  @Mutation(() => Outfit, { description: "Mark or unmark an outfit as favorite" })
  setFavorite(@GqlUserId() userId: number, @Args(new ZodValidationPipe(SetFavoriteSchema)) args: SetFavoriteArgs) {
    return this.outfitsService.update(userId, args.outfitId, { isFavorite: args.isFavorite });
  }

  @ResolveField(() => [ClothingItem])
  items(@Parent() outfit: OutfitParent, @Context() ctx: GqlContext) {
    // Already loaded by the service (e.g. setFavorite)? Then no extra query at all.
    return outfit.items ?? ctx.loaders.itemsByOutfitId.load(outfit.id);
  }

  @ResolveField(() => [OutfitWear])
  wears(@Parent() outfit: OutfitParent, @Context() ctx: GqlContext) {
    return ctx.loaders.wearsByOutfitId.load(outfit.id);
  }
}
```
**What & why**
- **`@Resolver(() => Outfit)`** says the field resolvers in this class belong to the `Outfit` type.
- **`@UseGuards(GqlAuthGuard)` on the class** protects every query and mutation in it.
- **`@Query` / `@Mutation`** add the operations to the schema's `Query` and `Mutation` types. The decorator's return type becomes the schema type, so `[Outfit]` becomes `[Outfit!]!`.
- **`@Args(new ZodValidationPipe(...))`** runs the Zod schema from section 2 on all arguments at once. It's the same pipe REST uses, reused unchanged.
- **`setFavorite` reuses REST's `update()`.** That's the same ownership check and the same write; there's no second version of the logic.
- **`@ResolveField` + `@Parent()`**
  - A field resolver receives the already-resolved parent object (the outfit) and computes one field of it.
  - `outfit.items ??` reuses items when the parent already carries them: `update()` returns the outfit with its items, so `setFavorite { items }` needs no extra query.
  - Otherwise it goes through the DataLoader.

**Example:**
1. `{ outfits { name items { name } } }` calls `outfits()`, which returns 2 outfits.
2. `items()` runs for each outfit.
3. The DataLoader turns those 2 calls into 1 query.
4. The response has exactly the requested shape.

**Differs from typical:** many tutorials write a "fat" resolver with Prisma queries inside. Ours stay thin: validation in the pipe, logic and ownership in the service. That's also why REST and GraphQL give identical answers.

**A naming detail:** the service is injected as `outfitsService`, not `outfits`. In a class, a constructor property and a method with the same name clash (TypeScript error "Duplicate identifier"), and `outfits` is already the query method.

### 9.2 New `wears/wears.resolver.ts`
```ts
@Resolver(() => OutfitWear)
@UseGuards(GqlAuthGuard)
export class WearsResolver {
  constructor(private readonly wears: WearsService) {}

  @Query(() => [OutfitWear], { description: "The logged-in user's most recent wears" })
  wearHistory(@GqlUserId() userId: number, @Args(new ZodValidationPipe(WearHistorySchema)) args: WearHistoryArgs) {
    return this.wears.history(userId, (args as WearHistoryDto).limit);
  }

  @Mutation(() => OutfitWear, { description: "Log that an outfit was worn (default: today)" })
  logWear(@GqlUserId() userId: number, @Args(new ZodValidationPipe(LogWearSchema)) args: LogWearArgs) {
    return this.wears.log(userId, args as LogWearDto);
  }

  @Mutation(() => OutfitWear, { description: "Delete a logged wear" })
  removeWear(@GqlUserId() userId: number, @Args(new ZodValidationPipe(ByIdSchema)) args: ByIdArgs) {
    return this.wears.remove(userId, args.id);
  }

  @ResolveField(() => Outfit)
  outfit(@Parent() wear: OutfitWear, @Context() ctx: GqlContext) {
    return ctx.loaders.outfitById.load(wear.outfitId);
  }
}
```
**What & why**
- The same pattern as `OutfitsResolver`.
- **The `as LogWearDto` casts.** The parameter has to be typed as the `@ArgsType` class, because Nest reads that class to build the schema. At runtime, though, the value is what the Zod pipe *returned* (trimmed note, default limit), and the cast says so.
- **`OutfitWear.outfit`** is the field resolver I added beyond the spec. Without it, `wearHistory` could only show ids. It's batched through `outfitById`.

**Example:** `{ wearHistory { wornOn outfit { name } } }` returned `[{"wornOn":"2026-11-30","outfit":{"name":"Walk"}}, ...]` with one query for the wears and one for all their outfits. `mutation { logWear(outfitId: 35) { outfit { items { wearCount } } } }` shows the trigger's updated count in the same response.

### 9.3 New `insights/insights.resolver.ts`
```ts
@Resolver()
@UseGuards(GqlAuthGuard)
export class InsightsResolver {
  constructor(private readonly insights: InsightsService) {}

  @Query(() => WardrobeStats, { description: "Wardrobe numbers for the logged-in user" })
  wardrobeStats(@GqlUserId() userId: number) {
    return this.insights.wardrobeStats(userId);
  }

  @Query(() => [ClothingItem], { description: "Items the logged-in user has never worn" })
  unwornItems(@GqlUserId() userId: number) {
    return this.insights.unwornItems(userId);
  }
}
```
**What & why:** `@Resolver()` takes no type because this class only adds top-level queries, not fields of a type. There are no arguments: the user comes from the token.

**Example (tested):** `wardrobeStats` returned `{ totalItems: 4, tops: 1, bottoms: 1, outerwear: 1, footwear: 1, totalOutfits: 2, favoriteOutfits: 1, totalWears: 3 }`, the numbers the setup expected.

---

## 10. Modules

```ts
// outfits/outfits.module.ts
@Module({
  controllers: [OutfitsController],
  providers: [OutfitsService, OutfitsResolver],
  exports: [OutfitsService], // WearsModule reuses its ownership check
})
export class OutfitsModule {}

// wears/wears.module.ts
@Module({
  imports: [OutfitsModule],
  providers: [WearsService, WearsResolver],
})
export class WearsModule {}

// insights/insights.module.ts
@Module({
  providers: [InsightsService, InsightsResolver],
})
export class InsightsModule {}

// app.module.ts
@Module({
  imports: [
    PrismaModule, GraphqlModule, HealthModule, AuthModule, ItemsModule,
    UploadsModule, OutfitsModule, WearsModule, InsightsModule,
  ],
})
export class AppModule {}
```
**What & why**
- Resolvers are **providers** (`providers: [...]`), not controllers. Nest finds every class with `@Resolver` across the imported modules and builds the schema from all of them.
- `OutfitsModule` holds both ways into the outfits feature (controller and resolver) around one service.
- `exports: [OutfitsService]` plus `imports: [OutfitsModule]` is how Nest lets one module use another's service. Without the export, `WearsService` couldn't receive `OutfitsService`.
- `PrismaService` needs no import anywhere because `PrismaModule` is `@Global()`.

**The structure in one sentence:** shared GraphQL setup (driver, context, loaders, depth limit, error format) in `graphql/`; each type, resolver and service in the feature folder it belongs to. Wears and insights are new features, so they got new modules.

**Differs from typical:** many GraphQL tutorials put all resolvers in one `graphql/resolvers` folder. Feature-based placement matches our REST structure and the project requirement, and keeps REST and GraphQL for one feature side by side.

---

## 11. Database fix

`server/prisma/migrations/20261129162624_wear_date_timezone_tolerance/migration.sql`:
```sql
ALTER TABLE "OutfitWear" DROP CONSTRAINT "OutfitWear_wornOn_not_future";
ALTER TABLE "OutfitWear" ADD CONSTRAINT "OutfitWear_wornOn_not_future" CHECK ("wornOn" <= CURRENT_DATE + 1);
```
**What & why**
- `CURRENT_DATE` is the database's date in **UTC**.
- At 1 a.m. in Beirut (UTC+2) it's still 11 p.m. the previous day in UTC. A user logging "today" would send a date the old CHECK called the future.
- Allowing one extra day covers every time zone ahead of UTC (the furthest is +14 hours, under one day).
- A CHECK can't be edited in place, so it's dropped and re-added **under the same name**. The API maps errors by that name, so the friendly message keeps working.
- Both statements run in the migration's single transaction, so there's no moment without the rule.

I created it with `prisma migrate dev --create-only`, which produced an empty migration because the Prisma schema didn't change. I wrote the SQL, then ran `migrate dev` and `prisma generate`.

**Example (tested):** on 29 November (UTC), `wornOn: "2026-11-30"` is accepted and `"2026-12-01"` is rejected with "The wear date cannot be in the future".

**Differs from typical:** a stricter fix would store each user's time zone and compare against their local date. One day of tolerance is simpler and enough for a wear log. The cost is that a UTC user could log tomorrow.

---

## 12. Generated schema and examples

### 12.1 `server/src/schema.gql` (generated, committed)
An excerpt:
```graphql
type Outfit {
  createdAt: DateTime!
  id: Int!
  isFavorite: Boolean!
  items: [ClothingItem!]!
  name: String!
  occasion: String
  updatedAt: DateTime!
  wears: [OutfitWear!]!
}

type Mutation {
  logWear(note: String, outfitId: Int!, wornOn: String): OutfitWear!
  removeWear(id: Int!): OutfitWear!
  setFavorite(isFavorite: Boolean!, outfitId: Int!): Outfit!
}
```
**What & why:** you never edit this file; Nest writes it from the decorators every time the server starts in development. It's committed because it's the most readable documentation of the API, and git diffs show exactly how the API changed.

### 12.2 `server/graphql-examples.md`
Ready-to-paste demo operations with variables: every query and mutation, the error demos (with their codes), the depth-limit query and the N+1 query. It also covers how to get a token and set the `Authorization: Bearer ...` header in the Sandbox, plus curl versions.

---

## Summary: where this differs from a typical approach

| Typical approach | Ours | Why |
|---|---|---|
| JWT logic copied into each guard (or Passport) | One `verifyBearerToken` used by both guards | REST and GraphQL can't drift apart |
| `class-validator` decorators on args | `@ArgsType` for the schema, Zod from `@styled/shared` for the rules | One set of rules for REST, GraphQL and the frontend |
| Fat resolvers with Prisma queries | Thin resolvers calling the same services as REST | Same behaviour on both APIs, less code |
| Request-scoped DataLoader providers | Loaders created in the context function | Fresh per request without making Nest rebuild the resolvers and services that use them every time |
| `graphql-depth-limit` package | Our own 30-line rule | The package is unmaintained; ours is easy to explain |
| Errors with random shapes or leaked messages | Standard `extensions.code`, field errors in `extensions.errors`, crashes masked twice | Clients can rely on the format and nothing internal leaks |
| `wearCount: { increment: 1 }` in code | Services only insert and delete; triggers recalculate | Counts stay correct for every writer |
| "Already logged?" SELECT before insert | Unique index plus error translation | No race between two quick taps |
| Dates as DateTime | `wornOn` as `"YYYY-MM-DD"` | A day can't shift to the previous day in other time zones |
| All resolvers in one folder | Resolvers in their feature modules | Matches the REST structure and the project requirement |
| Schema written once, then forgotten | Generated `schema.gql` committed | Always-current documentation |
