# AI Stylist walkthrough

The AI feature of STYLED, built on the Claude API (Anthropic). It has three parts:

- **Auto-tagging**: the user uploads a photo of a clothing item, and Claude suggests its name, category,
  styles, colours and seasons, which pre-fill the "add item" form.
- **Daily Looks**: the user takes an outfit-of-the-day selfie, Claude recognises which wardrobe items they
  are wearing, and the user confirms and posts it. Posting also logs a wear, so the wear statistics from the
  database step stay correct. Looks are private for now.
- **Outfit from a photo** (Part 2): a photo of an outfit, worn or laid out flat, becomes a saved outfit with a
  private cover photo. In both photo features, pieces that aren't in the wardrobe yet become **items without
  a photo**.

**Part 1** (sections 1–15) explains the first version: auto-tagging and Daily Looks. **Part 2** (sections 16–25)
explains the extension: photo-less items and outfit from a photo. Where Part 2 renamed or moved code, Part 1
already uses the current names, and a note points to the section that changed it.

The changes follow the path a request takes:

1. Packages and environment
2. Shared Zod schemas: strict and lenient
3. `AiService`: the only code that talks to Claude
4. Rate limiting and guards
5. Feature 1: auto-tagging
6. Uploads: shared upload rules and private selfies
7. Preparing a selfie (`private-photo.ts`)
8. Feature 2a: analysing a selfie (now `OutfitAnalysisService`)
9. Feature 2b: posting a look (`DailyLooksService.create`)
10. GraphQL for Daily Looks
11. Database: tables, constraints and triggers
12. Deleting things: photos follow their rows
13. Modules
14. Security summary
15. Testing and real costs

Part 2:

16. Overview: what changed and why
17. Database: photo-less items, outfit covers, `itemsWithoutPhoto`
18. Shared schemas: `new-item.ts`, the multipart fields, the new answer schemas
19. One analysis for two features (`OutfitAnalysisService`)
20. Creating items without a photo (`ItemsService.createWithoutPhoto`)
21. Daily Looks with new items
22. Outfit from a photo (`OutfitsService.createFromPhoto`)
23. Private outfit covers: `UploadsService`, REST and GraphQL
24. GraphQL: `hasPhoto`, `coverImageUrl`, `itemsWithoutPhoto`
25. Testing, real costs and endpoint counts

Each item has the code (long JSDoc comments shortened to keep it readable), **What & why**, an **Example**, and
**Differs from typical** where it applies.

---

## 1. Packages and environment

### 1.1 Packages (`server/package.json`)
```
@anthropic-ai/sdk@^1.14.0   sharp
```
**What & why**
- `@anthropic-ai/sdk`: the official Claude SDK. It handles authentication, retries, timeouts and typed
  errors, and ships a Zod helper (`betaZodOutputFormat`) that turns a Zod schema into the JSON Schema
  Claude must follow.
- `sharp`: a fast image library. It resizes selfies, strips their metadata (EXIF) and checks that a file
  really is an image.

### 1.2 `server/src/config/env.ts`
```ts
  // Optional: without a key the server still starts and the AI endpoints answer 503
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || undefined,
  AI_MODEL: process.env.AI_MODEL || "claude-sonnet-5-5",
  // Optional: AI requests allowed per user per hour (in-memory limiter, see AiRateLimiter)
  AI_RATE_LIMIT_PER_HOUR: Number(process.env.AI_RATE_LIMIT_PER_HOUR) || 20,
```
**What & why**
- **All three are optional.** Without a key, the rest of the app (auth, items, outfits, GraphQL) works
  normally, and only the two AI endpoints answer `503 "AI features are not configured"`.
- **`AI_MODEL`** lets you switch models without a code change. Sonnet 5.5 is a good balance of vision
  quality and price.
- **`AI_RATE_LIMIT_PER_HOUR`** defaults to 20 requests per user per hour. `Number("abc")` is `NaN` and
  `Number("")` is `0`, and both are falsy, so an invalid value falls back to 20.

**Example:** on Render, `ANTHROPIC_API_KEY` is set on the backend service (styled-api) only. The frontend
never sees the key.

**Differs from typical:** many tutorials make the server crash at startup when the key is missing. Here the AI
is an add-on, so a missing key only disables the AI endpoints.

---

## 2. Shared Zod schemas: `shared/src/schemas/ai.ts`

Every AI answer passes through **two** schemas:

| | Strict "answer" schema | Lenient "parse" schema |
|---|---|---|
| Example | `AiTagAnswerSchema` | `TagSuggestionSchema` |
| Used by | Claude (sent as the structured-output format) | our server, on the answer |
| Job | tells Claude exactly which JSON to produce | treats the answer as untrusted input |
| Invalid value | cannot be generated | is dropped, not fatal |

### 2.1 Strict answer schema
```ts
export const AiTagAnswerSchema = z.object({
  isClothing: z.boolean().describe("false if the photo does not show a clothing item, shoe or accessory"),
  name: z.string().describe("Short item name, 2 to 4 words, e.g. 'White linen shirt'"),
  category: z.enum(CATEGORIES),
  styles: z.array(z.enum(STYLES)),
  colors: z.array(z.enum(COLORS)).describe("Main visible colors, most dominant first"),
  seasons: z.array(z.enum(SEASONS)),
  confidence: z.number().describe("0 to 1: how sure you are about the category and colors"),
});
```
**What & why**
- It reuses the app's own enums (`CATEGORIES`, `COLORS`...), so Claude can only answer with values the
  database accepts. If someone adds a colour to `COLORS`, the AI learns it automatically.
- `.describe()` texts become `description` fields in the JSON Schema and act as mini-instructions per field.
- `isClothing` gives Claude an honest way out ("this is a photo of a cat") instead of forcing a made-up
  category.

### 2.2 Lenient parse schema
```ts
/** Keeps only the values that belong to `allowed`, without duplicates; anything else becomes []. */
function enumList<const T extends readonly string[]>(allowed: T) {
  return z.array(z.unknown()).catch([])
    .transform((values) => [...new Set(values.filter((v): v is T[number] => allowed.includes(v as string)))]);
}

export const TagSuggestionSchema = z
  .object({
    isClothing: z.boolean().catch(false),
    name: text(60),                     // trimmed, cut to 60 characters
    category: enumOrNull(CATEGORIES),   // invalid → null
    styles: enumList(STYLES),           // invalid values dropped
    colors: enumList(COLORS),
    seasons: enumList(SEASONS),
    confidence: Confidence,             // clamped to 0..1
  })
  .transform(({ isClothing, ...suggestion }) => ({
    suggestion,
    usable: isClothing && suggestion.category !== null && suggestion.name.length > 0,
  }));
```
**What & why**
- **Never trust model output, even when it's "guaranteed".** The API constrains the format, but a model
  change, an SDK bug or a fallback model could still produce something unexpected. The rule is the same as
  for user input: validate on the server.
- **Lenient instead of strict.** One invalid colour shouldn't throw away an otherwise good suggestion.
  `.catch()` replaces a broken field with a safe default, and `.transform()` filters, trims and clamps.
- **`usable`** decides whether the answer is worth showing: it must be clothing, with a category and a name.

**Example:** if an answer had `colors: ["BROWN", "BEIGE", "BROWN"]`, `BEIGE` isn't in `COLORS`, so the client
gets `["BROWN"]`, without the invalid value or the duplicate.

The same pattern is used for the analysis steps: `AiGarmentsAnswerSchema` with `GarmentsSchema`, and
`AiMatchAnswerSchema` with `MatchSchema` (Part 2, section 18, extended both). A garment without a valid category is dropped, because it can't be
compared to the wardrobe.

**Differs from typical:** most tutorials do `JSON.parse(answer)` and use the result directly, or validate it
with the same strict schema, which throws on the first odd value.

### 2.3 `shared/src/schemas/daily-look.ts`

> Part 2 (section 18) moved `jsonField` to `new-item.ts`, made `itemIds` optional and added `newItems`.
```ts
// Multipart form fields always arrive as strings, so arrays are sent as JSON ("[12, 5]")
function jsonField(value: unknown) {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return value; }
}

export const CreateDailyLookSchema = z
  .object({
    itemIds: z.preprocess(jsonField, z.array(z.number().int().positive(), "itemIds must be a JSON array of item ids")
      .min(1, "Pick at least one item").max(10, "An outfit can have at most 10 items")),
    confidences: z.preprocess(jsonField, z.array(z.number().min(0).max(1)).optional()),
    caption: Caption,           // trimmed, max 300, "" → null
    wornOn: IsoDate.nullish(),  // YYYY-MM-DD, default today
  })
  .superRefine((value, ctx) => {
    // confidences must line up with itemIds, and an item can't appear twice
  });
```
**What & why**
- Posting a look sends a file, so the request is `multipart/form-data`, where every field is a string.
  `z.preprocess(jsonField, ...)` turns the text `"[41, 43]"` into a real array **before** validation.
- `superRefine` holds the rules that involve two fields: one confidence per item, and no duplicates.
- `MyDailyLooksSchema` (limit 1–100, default 20) and `UpdateDailyLookSchema` (id plus caption) are used by
  the GraphQL resolver through the same `ZodValidationPipe` as REST.

---

## 3. `AiService`: the only code that talks to Claude (`server/src/ai/ai.service.ts`)

```ts
@Injectable()
export class AiService {
  // Created only when a key is configured, so the server starts without one
  private readonly client = env.ANTHROPIC_API_KEY
    ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 })
    : null;

  async ask({ task, system, content, answerSchema, effort, maxTokens }: AiRequest): Promise<unknown> {
    if (!this.client) throw new ServiceUnavailableException("AI features are not configured");

    const { type, schema } = betaZodOutputFormat(answerSchema);
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await this.client.beta.messages.create({
        model: env.AI_MODEL,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content }],
        output_config: { format: { type, schema }, effort },
        // If a safety classifier declines, the API retries on a fallback model by itself
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
    } catch (error) {
      throw this.toHttpError(task, error);
    }

    this.logUsage(task, response);
    if (response.stop_reason === "refusal") return null;     // logged with its category
    if (response.stop_reason === "max_tokens") return null;  // answer cut off

    const text = response.content.find((block) => block.type === "text");
    if (!text || text.type !== "text") return null;
    try { return JSON.parse(text.text); } catch { return null; }
  }
}
```
**What & why**
- **One wrapper for every AI call.** Both features call `ask()`, so error handling, logging and security
  rules live in one place.
- **Structured outputs (`output_config.format`)**: the JSON Schema generated from the strict Zod schema is
  sent with the request, and the API constrains generation to that schema. Claude can't answer with prose or
  with a colour that doesn't exist.
- **`effort`** controls how much the model reasons before answering. Labelling one photo uses `low`, which is
  fast and cheap. Comparing a selfie with wardrobe photos uses `medium`.
- **`maxRetries: 2` and `timeout: 60s`**: the SDK retries temporary failures (such as overload) on its own,
  with back-off.
- **Server-side fallback**: if a request is declined by a safety classifier, the API itself retries on a
  fallback model, with no extra code on our side.
- **Return `null` instead of throwing** for "no usable answer" (refusal, cut-off, invalid JSON). The caller
  decides what that means: tagging retries once, and analysis answers 502 with a friendly message.
- **Returns `unknown`**: the caller must validate it with the lenient schema before using it.

### 3.1 Error mapping
```ts
private toHttpError(task: string, error: unknown): HttpException {
  console.error(`[AI] ${task}: Claude API error ...`);   // full details: server log only
  const busy = error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError ||
    error instanceof Anthropic.APIConnectionError || (error instanceof Anthropic.APIError && error.status === 529);
  if (busy) return new ServiceUnavailableException("The AI stylist is busy, please try again in a minute");
  return new HttpException("The AI stylist could not process this request", HttpStatus.BAD_GATEWAY);
}
```
**What & why**
- **The client never sees provider errors.** They can contain request ids, account details or hints about
  the key. They are logged on the server and replaced by two generic messages.
- **503 vs 502**:
  - 503 ("busy, try again in a minute") means a temporary problem: overloaded, rate-limited by Anthropic,
    network or timeout.
  - 502 means anything else: the upstream service failed in a way that retrying soon won't fix.

### 3.2 Cost logging
```ts
const PRICES = { "claude-sonnet-5-5": [2, 10], "claude-opus-5-5": [4, 20], "claude-haiku-5-5": [0.1, 0.5] };
// → [AI] tag-item#1: claude-sonnet-5-5 in=1386 out=101 ≈ $0.0038
```
**What & why:** every call logs its real token usage and an estimated cost, so the cost per feature can be
measured instead of guessed (section 15).

**Differs from typical:**
- **No `tool_choice` trick.** Older tutorials get JSON out of a model by forcing a tool call
  (`tool_choice: {type: "tool"}`) and reading the tool's input. Sonnet 5.5 rejects forced tool choice, and
  structured outputs are the proper feature for "answer in this JSON shape".
- **No raw text sent back.** Many tutorials return the model's text straight to the browser.

---

## 4. Rate limiting and guards (`server/src/ai/ai-rate-limit.ts`)

### 4.1 `AiRateLimiter`: a sliding window per user
```ts
const WINDOW_MS = 60 * 60 * 1000; // 1 hour

@Injectable()
export class AiRateLimiter {
  private readonly hits = new Map<number, number[]>();   // userId → timestamps of recent requests

  take(userId: number): { allowed: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    const recent = (this.hits.get(userId) ?? []).filter((time) => now - time < WINDOW_MS);
    if (recent.length >= env.AI_RATE_LIMIT_PER_HOUR) {
      this.hits.set(userId, recent);
      // The oldest request in the window decides when the next slot frees up
      return { allowed: false, retryAfterSeconds: Math.ceil((recent[0]! + WINDOW_MS - now) / 1000) };
    }
    recent.push(now);
    this.hits.set(userId, recent);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
```
**What & why**
- **Why a limit at all?** Every AI request costs real money. Without a limit, one user (or a stolen token in
  a loop) could run up the bill.
- **Sliding window**: "at most 20 in any 60 minutes", not "20 per clock hour". With a fixed window a user
  could make 20 requests at 10:59 and 20 more at 11:00.
- **Per user, not per IP**: AI endpoints require login, so the user id is the fair key. Students on the same
  campus Wi-Fi share an IP.
- **`Retry-After`** tells the client exactly when the next slot frees up.

**Example:** with the default of 20, the 21st request within an hour gets
`429 {"message":"Too many AI requests, try again later"}` with the header `Retry-After: 2140`, about 36 minutes.

**Limits of this design** (also in the code comment): the counters live in memory, so a restart resets them,
and with several server instances each one counts separately. A shared store such as Redis would fix both.
That's acceptable for one Render instance.

### 4.2 The guards, and why their order matters
```ts
@UseGuards(JwtAuthGuard, AiConfiguredGuard, AiRateLimitGuard)
```
1. **`JwtAuthGuard`**: no valid token → 401. It also sets `req.userId`, which the limiter needs.
2. **`AiConfiguredGuard`**: no API key → 503. It runs **before** the limiter, so a request that can't work
   doesn't use up one of the user's 20 slots.
3. **`AiRateLimitGuard`**: over the limit → 429 with `Retry-After`.

**Differs from typical:** the usual choice is `@nestjs/throttler`, which limits per IP across the whole app.
Here the limit applies only to the expensive endpoints, counts per user, and is shared by both features
(one `AiRateLimiter` instance, exported by `AiModule`).

---

## 5. Feature 1: auto-tagging

### 5.1 `server/src/ai/ai.controller.ts`
```ts
// POST /api/ai/tag-item { imageUrl } → 200 { suggestion }
@Post("tag-item")
@HttpCode(200)
@UseGuards(JwtAuthGuard, AiConfiguredGuard, AiRateLimitGuard)
async tagItem(@UserId() userId: number, @Body(new ZodValidationPipe(TagItemRequestSchema)) dto: TagItemRequest) {
  return { suggestion: await this.tagging.suggest(userId, dto.imageUrl) };
}
```
**What & why:** `@HttpCode(200)` is there because Nest's default for POST is 201 Created, and nothing is
created: this is a question with an answer.

### 5.2 `server/src/ai/tagging.service.ts`
```ts
async suggest(userId: number, imageUrl: string): Promise<TagSuggestion> {
  if (!this.uploads.isOwnImageUrl(imageUrl, userId)) {
    throw new BadRequestException("Use an image uploaded to STYLED");
  }

  // Image by URL: Claude downloads it itself. 1024 px is plenty and costs far fewer tokens.
  const image = { type: "image", source: { type: "url", url: this.uploads.resizedUrl(imageUrl, 1024) } };

  for (let attempt = 1; attempt <= 2; attempt++) {
    const answer = await this.ai.ask({
      task: `tag-item#${attempt}`, system: SYSTEM, content: [image, { type: "text", text: PROMPT }],
      answerSchema: AiTagAnswerSchema, effort: "low", maxTokens: 4000,
    });
    const parsed = TagSuggestionSchema.safeParse(answer ?? {});
    if (parsed.success && parsed.data.usable) return parsed.data.suggestion;
  }
  throw new HttpException("Couldn't analyse this image, please fill the details in manually", HttpStatus.BAD_GATEWAY);
}
```
**What & why**
- **Two-step flow.** The user first uploads the photo (`POST /api/uploads/image`, unchanged) and then sends
  its URL here. The client already does that upload for the "add item" form, so tagging reuses it.
- **`isOwnImageUrl`** accepts only our own Cloudinary account, in **this user's** folder. Without it, anyone
  could use our API key to analyse any image on the internet (a cost and abuse risk), or someone else's photo.
- **`resizedUrl(…, 1024)`** asks Cloudinary for a smaller copy through a URL transformation. Image tokens grow
  with pixel count (about width × height / 750), so a 4000 px phone photo would cost about 15× more without
  being recognised any better.
- **The prompt lists the allowed values**, and the structured-output schema enforces them. Both help: the
  prompt explains the meaning ("MULTICOLOR only for patterns"), and the schema guarantees the format.
- **One retry**: if the first answer isn't usable (a refusal, or `isClothing: false` on a borderline photo),
  a second try often works. After two failures the user fills in the form by hand, so the feature fails softly.
- **Nothing is saved.** The suggestion only pre-fills the form, and the user stays in control.

**Example (real test run):** a photo of an orange and white chevron sweater →
```json
{ "name": "Chevron knit sweater", "category": "TOP", "styles": ["CASUAL","VINTAGE","CHIC"],
  "colors": ["BROWN","WHITE"], "seasons": ["FALL","WINTER","SPRING"], "confidence": 0.85 }
```

---

## 6. Uploads: shared upload rules and private selfies

### 6.1 New `server/src/uploads/image-upload.ts`
```ts
export function imageUpload(field: string) {
  return FileInterceptor(field, {
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
    fileFilter: (_req, file, cb) => cb(null, ALLOWED_TYPES.includes(file.mimetype)),
  });
}
export function missingImage(field: string) {
  return new BadRequestException(`Attach a JPEG, PNG or WEBP image in the '${field}' field`);
}
```
**What & why:** the upload rules used to sit inside `UploadsController` for the field `image`. Daily Looks
needs the same rules for a field called `photo`, so they moved into a small factory. The existing
`POST /api/uploads/image` behaves exactly as before.

### 6.2 `UploadsService`: new methods

> Part 2 (section 23) made these methods work for any private folder (`looks` for selfies, `outfits` for
> covers). Their original names were `uploadLook`, `lookUrl` and `deleteLooks`.

```ts
uploadPrivateImage(buffer: Buffer, userId: number, folder: "looks" | "outfits"): Promise<string> {
  // folder styled/users/<id>/<folder>, type "authenticated", format jpg → resolves with the public_id
}

privateImageUrl(publicId: string, ttlSeconds = PRIVATE_URL_TTL_SECONDS /* 15 min */): string {
  return cloudinary.utils.private_download_url(publicId, "jpg", {
    type: "authenticated", resource_type: "image",
    expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
}

async deletePrivateImages(publicIds: (string | null | undefined)[]): Promise<void> { /* destroy each; log failures, never throw */ }
isOwnImageUrl(url: string, userId: number): boolean { /* https, our cloud, /image/upload/, user's folder */ }
isCloudinaryUrl(url: string | null): url is string { /* public image of our cloud */ }
resizedUrl(url: string, maxSize: number): string {
  return url.replace("/image/upload/", `/image/upload/c_limit,w_${maxSize},h_${maxSize},q_auto,f_jpg/`);
}
```
**What & why**
- **Selfies are private.** Clothing photos are public (`type: "upload"`): anyone with the URL can see them,
  which is fine for a photo of a shirt. A selfie is a photo of a person, so it's uploaded with
  **authenticated delivery** and has **no** public URL at all.
- **Signed, expiring links.** `privateImageUrl` signs a download link that stops working after 15 minutes. If the link
  leaks (copied into a chat, left in browser history), it soon becomes useless. Signing is a local
  computation with the API secret, so it costs no network call.
- **Only the public id is stored** (`OutfitPost.imagePublicId`), never a URL, because a URL would expire.
  Every read generates a fresh link.
- **`deletePrivateImages` never throws.** It runs **after** a database delete succeeded. If Cloudinary is down, the
  photo becomes an orphan in Cloudinary (logged), but the user's delete still succeeds.
- **`c_limit,w_…,h_…`** is a Cloudinary URL transformation: "fit inside this box, never enlarge".
  Cloudinary creates the smaller version on the first request and caches it.

**Example:** `imageUrl` in a look response looks like
`https://api.cloudinary.com/v1_1/<cloud>/image/download?...&expires_at=1796123740&signature=...`.
Opening it 16 minutes later fails.

**Differs from typical:** most apps store a public `secure_url` for every image. A plain *signed* Cloudinary URL
wouldn't be enough either, because it works forever once shared. `private_download_url` with `expires_at` is
what gives a real expiry.

---

## 7. Preparing a selfie (`server/src/uploads/private-photo.ts`)

> Part 2 moved this file from `daily-looks/look-photo.ts` and renamed `prepareLookPhoto` to
> `preparePrivatePhoto`, because outfit photos go through it too.

```ts
const MAX_SIDE = 1568;

export async function preparePrivatePhoto(buffer: Buffer): Promise<Buffer> {
  try {
    return await sharp(buffer, { failOn: "error" })
      .rotate() // honour EXIF orientation before the metadata is dropped
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer(); // sharp keeps no metadata unless asked to
  } catch {
    throw new BadRequestException("This file is not a valid JPEG, PNG or WEBP image");
  }
}
```
**What & why:** every selfie goes through this before it reaches Claude or Cloudinary.
1. **Real image check.** multer only checks the *declared* type (`image/jpeg`), which the client controls.
   sharp actually decodes the file, so a renamed PDF or script fails with a clear 400.
2. **Privacy.** Phone photos carry EXIF metadata, often including **GPS coordinates**. Re-encoding without
   metadata removes it. `.rotate()` applies the orientation tag first, so the photo isn't sideways after the
   tag is gone.
3. **Size.** Claude scales images above about 1568 px down anyway, so larger images only cost upload time.
   Resizing also makes the stored photo smaller.

**Differs from typical:** most upload code stores the file as received, metadata and all.

---

## 8. Feature 2a: analysing a selfie

> This was `daily-looks/look-analysis.service.ts`. Part 2 (section 19) moved it to
> `ai/outfit-analysis.service.ts` so outfit-from-photo can use it too. It replaced `hasPerson` with a
> `photoType`, describes each piece as a ready-to-create item, and also sends items without a photo as
> text-only candidates. The code below is the first version. The ideas (two steps, candidates picked by our
> code, ids filtered) are unchanged.

`POST /api/ai/daily-look/analyze` (multipart field `photo`) → `{ matches, unmatched }`. Nothing is stored.

### 8.1 Two steps instead of one
```ts
// (a) What is the person wearing?  selfie → [{category, colors, description}]
const garmentsAnswer = await this.ai.ask({ task: "daily-look:garments", ..., effort: "low" });
const { hasPerson, garments } = GarmentsSchema.parse(garmentsAnswer);
if (!hasPerson || garments.length === 0) {
  throw new BadRequestException("We couldn't see a person wearing clothes in this photo");
}

// Only wardrobe items that could be one of those garments go to step (b)
const candidates = await this.pickCandidates(userId, garments);
if (candidates.length === 0) return { matches: [], unmatched: garments... };

// (b) Which candidates are worn?  selfie + a labelled 320 px thumbnail per candidate
for (const item of candidates) {
  content.push(
    { type: "text", text: `Candidate id ${item.id}: ${item.category}, ${JSON.stringify(item.name)}` },
    { type: "image", source: { type: "url", url: this.uploads.resizedUrl(item.imageUrl, THUMBNAIL_SIZE) } }
  );
}
const matchAnswer = await this.ai.ask({ task: "daily-look:match", ..., effort: "medium" });
```
**What & why**
- **Why not send the whole wardrobe at once?** A wardrobe can have 100+ items. Sending every photo would be
  slow and expensive, and with so many images the model is more likely to confuse items.
- **Step (a) is cheap and filters early.** It describes what's visible. If there's no person (a product photo,
  a landscape), the request stops there, after one small call.
- **`pickCandidates` happens in our code, not in the AI.** It keeps wardrobe items with the same category as a
  seen garment and at least one shared colour, sorts them by colour overlap and then by `wearCount` (items worn
  often are more likely), and keeps at most 20. Only items with a photo on our Cloudinary are kept, because
  an unreachable URL would make the whole Claude request fail.
- **Step (b) compares photos.** Each thumbnail is preceded by a text label with its id, so Claude can answer
  with ids. The prompt asks for "plausibly the SAME piece, not just similar", which avoids "you own a white
  shirt, so this white shirt must be it".
- **The selfie is sent as base64**, not by URL. At this point it isn't stored anywhere (private, not yet
  posted), so there is no URL Claude could download.

### 8.2 Never trust ids from the AI
```ts
const byId = new Map(candidates.map((item) => [item.id, item]));
const seen = new Set<number>();
const matches = MatchSchema.parse(matchAnswer).matches
  .filter(({ itemId }) => byId.has(itemId) && !seen.has(itemId) && seen.add(itemId))
  .sort((a, b) => b.confidence - a.confidence)
  .map(({ itemId, confidence }) => ({ item: byId.get(itemId)!, confidence }));
```
**What & why:** the model could, in theory, answer with an id we never offered, for example another user's
item id from a prompt-injection text visible in the photo. Only ids from **our own candidate list** are kept,
and those are all this user's items. Duplicates are removed and the best match comes first.

**Example (real test run):** a street photo of a man in a brown blazer, burgundy trousers and brown suede
shoes, against a test wardrobe of 6 items:
```json
{ "matches": [ { "item": { "name": "Brown blazer", ... }, "confidence": 0.9 },
               { "item": { "name": "Brown suede shoes", ... }, "confidence": 0.85 } ],
  "unmatched": [ { "category": "TOP", "description": "light striped button-up shirt in white and gray" },
                 { "category": "BOTTOM", "description": "dark burgundy-brown slim trousers" },
                 { "category": "ACCESSORIES", "description": "pink socks" } ] }
```
The wardrobe's trousers were a *different* (dark grey) pair, and the AI correctly did not match them.

**Differs from typical:** a typical "AI outfit recogniser" sends one image with one prompt and trusts the
answer. Here the work is split: the AI does vision, and our code does filtering, ownership and the final
decision.

---

## 9. Feature 2b: posting a look (`server/src/daily-looks/daily-looks.service.ts`)

> Part 2 (section 21) adds `newItems`: pieces created without a photo inside the same transaction.

`POST /api/ai/daily-look` (multipart: `photo`, `itemIds`, optional `confidences`, `caption`, `wornOn`) → 201
`{ look }`. **No AI call happens here**: the user already confirmed the items. So this endpoint has no AI
guards, works without a key and doesn't count against the limit.

```ts
async create(userId: number, photo: Buffer, dto: CreateDailyLookDto) {
  const jpeg = await preparePrivatePhoto(photo);
  const today = new Date().toISOString().slice(0, 10);
  const day = dto.wornOn ?? today;

  // 1. Fail fast, before spending an upload
  await this.assertOwnsItems(userId, dto.itemIds, this.prisma);
  await this.assertNoLookThatDay(userId, day, today);

  // 2. Upload the selfie (slow, so OUTSIDE the transaction)
  const imagePublicId = await this.uploads.uploadPrivateImage(jpeg, userId, "looks");
  try {
    // 3. ONE transaction: outfit (reused or created) → wear → post → post items
    const { postId, outfitReused } = await this.prisma.$transaction(async (tx) => {
      await this.assertOwnsItems(userId, dto.itemIds, tx);
      const existing = /* an outfit of this user with EXACTLY these items */;
      const outfit = existing ?? (await tx.outfit.create({ data: { userId, name: lookName(day), clothingItems: {...} } }));
      const loggedWear = await tx.outfitWear.findUnique({ where: { outfitId_wornOn: { outfitId: outfit.id, wornOn: ... } } });
      const wear = loggedWear ?? (await this.wears.log(userId, { outfitId: outfit.id, wornOn: day, note: null }, tx));
      const post = await tx.outfitPost.create({ data: { userId, outfitId: outfit.id, wearId: wear.id, imagePublicId,
        caption: dto.caption, items: { create: dto.itemIds.map((id, i) => ({ clothingItemId: id, confidence: dto.confidences?.[i] ?? 1 })) } } });
      return { postId: post.id, outfitReused: existing !== undefined };
    }, { maxWait: 10000, timeout: 15000 });
    ...
  } catch (error) {
    // 4. The transaction rolled back (nothing was written), so the photo must go too
    await this.uploads.deletePrivateImages([imagePublicId]);
    if (/* P2002 on OutfitPost */) throw this.duplicateLook(day, today);
    throw error;
  }
}
```
**What & why**
- **A look is more than a photo.** It's an outfit that was worn on a day, so posting it:
  - **Reuses or creates an outfit.** If the user already has an outfit with *exactly* these items, it's
    reused (`outfitReused: true`), so the same combination isn't saved twice. Otherwise a new outfit named
    "Look of 29 Nov 2026" is created.
  - **Logs a wear** through `WearsService.log`, the same method the GraphQL `logWear` mutation uses. The
    database triggers from step 1 then update each item's `wearCount` and `lastWornAt`, so the wardrobe
    statistics include Daily Looks automatically. If the outfit was already logged for that day without a
    photo, that wear is reused.
  - **Creates the post and its items**, with the AI confidence per item (1 for items the user added by hand).
- **All or nothing.** Steps 3a–3d run in one database transaction. If any of them fails, none of them is
  saved. `wears.log(…, tx)` takes the transaction client (the `Db` type), so it joins the same transaction.
- **The upload is outside the transaction** because it takes a second or two, and a transaction should be
  short (it holds locks and a connection). The cost is a possible orphan photo, and the `catch` handles it:
  if the transaction fails, the photo is deleted again.
- **Checks happen three times, on purpose.**
  1. Before the upload: a cheap check, so no upload is wasted on a request that will fail.
  2. Inside the transaction: correct even if something changed in between.
  3. In the database: triggers and the unique index (section 11), the final guarantee.
- **The race case.** If two posts for the same day arrive at the same moment, both pass the early check, but
  the unique index `(userId, postedOn)` lets only one insert succeed. The other gets Prisma error `P2002`,
  which is turned into the same friendly 409.

**Example:** a second look on the same day → `409 {"message":"You already posted a look today"}`. For another
date the message is "You already posted a look for that day".

**Differs from typical:** a typical upload handler uploads the file, inserts a row, and hopes both succeed.
Here the order (validate → upload → transaction → compensate) means no half-created looks and no orphan photos.

---

## 10. GraphQL for Daily Looks

REST handles the two endpoints that receive a **file** (GraphQL has no standard file upload). Reading, editing
and deleting looks is GraphQL, following the same conventions as the GraphQL step.

### 10.1 Model `daily-looks/models/daily-look.model.ts`
```ts
@ObjectType({ description: "An outfit-of-the-day selfie (private for now)" })
export class DailyLook {
  @Field(() => Int) id!: number;
  @Field(() => String, { nullable: true }) caption!: string | null;
  @Field({ description: "Day of the look, YYYY-MM-DD" }) postedOn!: string;
  @Field(() => PostVisibility) visibility!: PostVisibility;
  // outfitId, wearId, createdAt, updatedAt
}

@ObjectType() export class DailyLookItem {
  @Field(() => Float) confidence!: number;
  @Field(() => ClothingItem) item!: ClothingItem;
}
```
**What & why:** `imagePublicId` is deliberately **not** a field. Clients only ever get the signed, expiring
`imageUrl`. `PostVisibility` is registered in `graphql/enums.ts` like the other enums.

### 10.2 Resolver `daily-looks/daily-looks.resolver.ts`
```ts
@Resolver(() => DailyLook)
@UseGuards(GqlAuthGuard)
export class DailyLooksResolver {
  @Query(() => [DailyLook]) myDailyLooks(@GqlUserId() userId, @Args(new ZodValidationPipe(MyDailyLooksSchema)) args) {...}
  @Query(() => DailyLook)   dailyLook(...)        // NOT_FOUND if missing or another user's
  @Mutation(() => DailyLook) updateDailyLook(...)  // caption null or "" clears it
  @Mutation(() => Boolean)  deleteDailyLook(...)   // also deletes the photo and the wear

  @ResolveField(() => String) imageUrl(@Parent() look) { return this.uploads.privateImageUrl(look.imagePublicId); }
  @ResolveField(() => Outfit) outfit(@Parent() look, @Context() ctx) { return ctx.loaders.outfitById.load(look.outfitId); }
  @ResolveField(() => OutfitWear) wear(...)        { return ctx.loaders.wearById.load(look.wearId); }
  @ResolveField(() => [DailyLookItem]) items(...)  { return ctx.loaders.postItemsByPostId.load(look.id); }
}
```
**What & why**
- **Same building blocks as the GraphQL step:** `GqlAuthGuard`, `@GqlUserId()`, Zod validation through
  `ZodValidationPipe`, and the error codes `NOT_FOUND`, `BAD_USER_INPUT` and `UNAUTHENTICATED`.
- **`imageUrl` is a field resolver**, so a fresh 15-minute link is signed every time a client asks. Looks that
  were loaded long ago just need to be queried again.
- **Two new DataLoaders** in `graphql/loaders.ts`:
  - `wearById` (wear id → wear)
  - `postItemsByPostId` (post id → its items with confidence, best first)

  `outfitById` is reused. Listing 20 looks with their outfit, wear and items costs **4 queries** instead of
  61 (the N+1 problem).

**Example:**
```graphql
query { myDailyLooks(limit: 10) { postedOn caption imageUrl outfit { name } items { confidence item { name } } } }
```

---

## 11. Database: tables, constraints and triggers

Migration `server/prisma/migrations/20261129212257_daily_looks/migration.sql`. Like the database step, it is
**additive only**: two new tables and an enum, with no existing table or column changed. The old Express app on
the same database keeps working.

### 11.1 Schema (`server/prisma/schema.prisma`)
```prisma
enum PostVisibility { PRIVATE FOLLOWERS PUBLIC }

model OutfitPost {
  id            Int            @id @default(autoincrement())
  imagePublicId String         // Cloudinary id of the private selfie (never a URL)
  caption       String?        // max 300 (CHECK)
  postedOn      DateTime       @default(dbgenerated("CURRENT_DATE")) @db.Date // set to the wear's day by a trigger
  visibility    PostVisibility @default(PRIVATE)
  createdAt     DateTime       @default(now())
  updatedAt     DateTime       @default(now()) @updatedAt
  userId Int;  outfitId Int;  wearId Int @unique   // one post per wear
  items  PostItem[]
  @@unique([userId, postedOn])   // one Daily Look per user per day
  @@index([outfitId])
}

model PostItem {
  postId Int;  clothingItemId Int;  confidence Float   // 0..1 (CHECK)
  @@id([postId, clothingItemId])
  @@index([clothingItemId])
}
```
**What & why**
- **`OutfitPost` links to a wear**, not only to an outfit. A look *is* the record of wearing that outfit on
  that day, and `wearId @unique` makes the relation one-to-one.
- **`PostItem`** is its own table, not just the outfit's items, because it stores *how sure the AI was* for
  each item in that particular photo.
- **`@@unique([userId, postedOn])`** enforces "one look per day" in the database. It also serves as the index
  for "my looks, newest first", so no extra index is needed.
- **`PostVisibility` already has FOLLOWERS and PUBLIC**, so a future social feed needs no enum migration.

### 11.2 CHECK constraints
```sql
ALTER TABLE "OutfitPost" ADD CONSTRAINT "OutfitPost_caption_length"
  CHECK ("caption" IS NULL OR char_length("caption") <= 300);
ALTER TABLE "OutfitPost" ADD CONSTRAINT "OutfitPost_visibility_private_only"
  CHECK ("visibility" = 'PRIVATE');
ALTER TABLE "PostItem" ADD CONSTRAINT "PostItem_confidence_range"
  CHECK ("confidence" >= 0 AND "confidence" <= 1);
```
**What & why:** `visibility_private_only` is a **privacy guarantee at the lowest level**. Social features don't
exist yet, so whatever writes to the table (a bug, a script, a future endpoint), a selfie can't become public
by accident. Opening the feed later means dropping this one constraint.

### 11.3 Ownership triggers (ST004, ST005)
```sql
CREATE FUNCTION styled_check_post_owner() RETURNS trigger ... AS $$
BEGIN
  -- outfit and wear must belong to the post's user → else ST004
  -- the wear must be a wear of the post's outfit    → else ST005
  NEW."postedOn" := wear_row."wornOn";   -- the post's day IS the wear's day
  RETURN NEW;
END; $$;

CREATE FUNCTION styled_check_post_item_owner() ...  -- a post may only tag its owner's items → ST004
```
**What & why**
- Foreign keys only check that a row *exists*, not *whose* it is. These triggers stop a post from pointing
  at someone else's outfit, wear or clothing item. They follow the same pattern as ST001–ST003 from the
  database step.
- **`postedOn` is set by the trigger** from the wear's day, so "one look per day" means "per day worn",
  and the two dates can never disagree.
- `database-errors.ts` maps ST004 to "One or more items were not found" and ST005 to "This wear does not
  belong to that outfit". The CHECK names and the `OutfitPost` unique violation get friendly messages too.

### 11.4 Deleting a post deletes its wear
```sql
CREATE FUNCTION styled_delete_post_wear() RETURNS trigger ... AS $$
BEGIN
  DELETE FROM "OutfitWear" WHERE id = OLD."wearId";
  RETURN NULL;
END; $$;
CREATE TRIGGER "OutfitPost_delete_wear" AFTER DELETE ON "OutfitPost" FOR EACH ROW EXECUTE FUNCTION styled_delete_post_wear();
```
**What & why:** posting created the wear, so deleting the post removes it. The wear's own trigger from the
database step then recalculates `wearCount` and `lastWornAt`. In the other direction (deleting a wear or an
outfit), the foreign-key cascade deletes the post, and this trigger's DELETE simply matches nothing.

**Example:** an item has `wearCount = 3` → post a look with it → 4 → delete the look → back to 3, with no
application code involved.

**Differs from typical:** most apps put "who owns what" and "keep counts in sync" only in services. Here the
database enforces them, so they hold for every client, including the old Express app.

---

## 12. Deleting things: photos follow their rows

A selfie lives in Cloudinary and its row lives in Postgres. When the row goes, the photo must go too:

| Deleted through | Database | Code that deletes the selfie |
|---|---|---|
| `deleteDailyLook` (GraphQL) | post deleted → trigger deletes the wear | `DailyLooksService.remove` |
| `removeWear` (GraphQL) | wear deleted → cascade deletes its post | `WearsService.remove` (loads `include: { post: true }` first) |
| `DELETE /api/outfits/:id` | outfit deleted → cascade deletes wears and posts | `OutfitsService.remove` (collects the posts' `imagePublicId` first) |

**What & why:** the database can cascade rows but can't call Cloudinary. So each service reads the photo ids
**before** the delete and removes the photos **after** it succeeds. If the database delete fails, the photos stay.

---

## 13. Modules

```ts
// ai/ai.module.ts
@Module({
  imports: [UploadsModule],
  controllers: [AiController],
  providers: [AiService, AiRateLimiter, AiConfiguredGuard, AiRateLimitGuard, TaggingService, OutfitAnalysisService],
  exports: [AiService, AiRateLimiter, AiConfiguredGuard, AiRateLimitGuard, OutfitAnalysisService],
})
export class AiModule {}

// daily-looks/daily-looks.module.ts
@Module({
  imports: [AiModule, ItemsModule, UploadsModule, WearsModule],
  controllers: [DailyLooksController],
  providers: [DailyLooksService, DailyLooksResolver],
})
export class DailyLooksModule {}
```
**What & why**
- **`AiModule`** owns the Claude client and the limiter. It **exports** them, so `DailyLooksModule` uses the
  *same* `AiRateLimiter` instance. Tagging and analysis therefore share one budget of 20 per hour.
- **`DailyLooksModule`** reuses `WearsService` (wear logging), `UploadsService` (photos), `ItemsService`
  (photo-less items, Part 2) and the exported `OutfitAnalysisService` instead of duplicating them.
  `UploadsModule` exports `UploadsService` for that.
- Both are registered in `app.module.ts`. The resolver is picked up by the code-first GraphQL schema
  automatically (`schema.gql` gained `DailyLook`, `DailyLookItem`, `PostVisibility` and the 4 operations).

---

## 14. Security summary

| Risk | Protection |
|---|---|
| API key leaks | Server-side only (env variable on the backend); never in responses or logs |
| Provider error details reach the client | `toHttpError` logs them and returns two generic messages |
| Raw AI output reaches the client | Every answer is re-validated with a lenient Zod schema; ids filtered to our candidates |
| Someone uses our key for any image | `isOwnImageUrl`: only this user's own uploads |
| Cost abuse | 20 AI requests per user per hour (sliding window, 429 with `Retry-After`); small images |
| Fake image files | sharp decodes the file; anything else is a 400 |
| GPS location in photos | sharp strips all metadata |
| Selfie seen by others | Authenticated delivery, 15-minute signed links, public id never exposed, DB CHECK "PRIVATE only" |
| Tagging another user's items | Service check + ST004 triggers |
| Half-created looks or orphan photos | One transaction; compensating photo delete on failure |
| Prompt injection in a photo | The AI can only pick from ids we offered; nothing it says is executed |
| Outfit cover seen by others (Part 2) | Same as selfies: authenticated delivery, signed 15-minute links, public id never exposed |
| A private photo leaking into a public clothing photo (Part 2) | New items are created without a photo; the private photo is never cropped (section 20) |
| Unchecked AI suggestion saved as an item (Part 2) | `newItems` go through `NewItemSchema` (same rules as `CreateItemSchema`) and the database CHECKs |

---

## 15. Testing and real costs

The automated test run used a real key against a local server. It created a test user and a 6-item test
wardrobe, then:

| Test | Result |
|---|---|
| Tag a sweater photo | 200, sensible suggestion (section 5) |
| Analyse a street photo | 200, 2 correct matches, the 3 garments not in the wardrobe listed as unmatched (section 8) |
| Analyse a product photo with no person | 400 "We couldn't see a person wearing clothes in this photo" |
| Post the look, then `deleteDailyLook` | 201 with a signed `imageUrl`, then the look, its wear and its selfie were deleted |
| Rate limit (earlier run, with `AI_RATE_LIMIT_PER_HOUR=3` so it could be reached cheaply) | 4th request → 429 with `Retry-After` |
| No key / invalid key (earlier run) | 503 "not configured" / generic 502, details only in the log |

Afterwards the test user, its items and all its Cloudinary images were deleted.

**Measured cost** (from the `[AI]` log lines, Claude Sonnet 5.5):

| Call | Input / output tokens | Cost |
|---|---|---|
| tag-item | 1,386 / 101 | $0.0038 |
| Daily Look analysis (2 calls) | 2,476 / 346 | $0.0084 |
| "no person" check (1 call) | 1,106 / 19 | $0.0024 |

The test photos were small (about 400 px). Real phone selfies are larger (up to 1568 px after resizing, about
2,500 tokens, sent in both steps), so a real analysis costs roughly $0.015–0.03. At 20 requests per hour, one
user can spend at most about $0.60 per hour. More detail and demo requests are in `server/ai-examples.md`.

---

# Part 2: photo-less items and outfit from a photo

## 16. Overview: what changed and why

| Before | After |
|---|---|
| The analysis listed pieces that aren't in the wardrobe as `{ category, description }`, and the user had to add them by hand, with a photo | Each unmatched piece comes with a ready-to-create `suggestion` (name, category, colours, styles, seasons, confidence), and posting can create it immediately **without a photo** |
| Every item needed an `imageUrl` | `imageUrl` is optional: `null` means "needs photo", and the photo can be added later with PATCH |
| Only Daily Looks used the photo analysis | The same service also serves **outfit from a photo** (a person wearing it, or a flat-lay) |
| Outfits had no picture | An outfit can have a **private cover photo**, served only through signed, expiring links |

New REST endpoints: `POST /api/ai/outfit-photo/analyze`, `POST /api/outfits/from-photo` and
`PUT /api/outfits/:id/cover`. Every existing endpoint behaves as before. The one visible change: outfit
responses gained a `coverImageUrl` field, which is `null` for existing outfits.

---

## 17. Database (`migrations/20261201131050_photo_less_items_and_outfit_covers`)

```prisma
model ClothingItem {
  imageUrl  String? // null = "needs photo" (added by the AI from an outfit photo, or created without one)
}
model Outfit {
  // Cloudinary public id of the optional cover photo (private: authenticated delivery, signed URLs only)
  coverImagePublicId String?
}
```
```sql
ALTER TABLE "ClothingItem" ALTER COLUMN "imageUrl" DROP NOT NULL;
ALTER TABLE "Outfit" ADD COLUMN "coverImagePublicId" TEXT;

-- A missing photo is NULL, never an empty string
ALTER TABLE "ClothingItem" ADD CONSTRAINT "ClothingItem_imageUrl_not_blank"
  CHECK ("imageUrl" IS NULL OR btrim("imageUrl") <> '');

-- WardrobeStats gets one more column, at the end
CREATE OR REPLACE VIEW "WardrobeStats" AS
SELECT ..., coalesce(i.without_photo, 0) AS "itemsWithoutPhoto"
FROM "User" u
LEFT JOIN (SELECT "userId", ..., (count(*) FILTER (WHERE "imageUrl" IS NULL))::integer AS without_photo
           FROM "ClothingItem" GROUP BY "userId") i ON ...
```
**What & why**
- **Additive and backward compatible**, like every earlier migration. Dropping NOT NULL and adding a nullable
  column can't break existing readers or writers. Before the CHECK was written, the existing data was
  checked: 0 rows violated it.
- **One meaning for "no photo".** Without the CHECK, "no photo" could be `NULL`, `''` or `'   '`, and every query
  and the client would have to test all three. The CHECK makes `NULL` the only form, so the view can simply
  count `"imageUrl" IS NULL`.
- **`CREATE OR REPLACE VIEW` can only add columns at the end.** The existing columns keep their names, order
  and types, so `InsightsService` and every other reader of the view keep working.
- **The cover stores a public id, not a URL**, for the same reason as Daily Looks: the URL is signed on each
  read and expires.

**Example:** a user with 8 items, 3 of them created from a photo → `wardrobeStats { itemsWithoutPhoto }` = 3.
After a photo is added to one of them → 2. The view computes this, with no counter column to keep in sync.

**Differs from typical:** apps usually store a placeholder image URL for "no photo". Here `NULL` is an explicit
state that the database counts and constrains.

---

## 18. Shared schemas

### 18.1 `clothing.ts`: `imageUrl` optional
```ts
  // Optional: an item can be created without a photo (stored as null = "needs photo") and get one
  // later through PATCH /api/items/:id { imageUrl }
  imageUrl: z.url("Invalid image URL").optional(),
```
**What & why:** `UpdateItemSchema` is `CreateItemSchema.partial()`, so PATCH automatically accepts the photo
later. An empty string is still invalid (`z.url`), and so is the database CHECK. `ItemsService.create` stores
a missing `imageUrl` as an explicit `null`.

### 18.2 New `new-item.ts`: what both multipart endpoints share
```ts
export const NewItemSchema = CreateItemSchema.omit({ imageUrl: true }).extend({
  styles: z.array(z.enum(STYLES)).default([]),
  seasons: z.array(z.enum(SEASONS)).default([]),
  confidence: z.number().min(0).max(1).default(1),
});

export const ItemIdsField = z.preprocess(jsonField, z.array(z.number().int().positive(), "...").default([]));
export const NewItemsField = z.preprocess(jsonField, z.array(NewItemSchema, "...").default([]));

export function checkPieces(value: { itemIds: number[]; newItems: unknown[] }, ctx: z.RefinementCtx) {
  // 1 to 10 pieces in total (itemIds + newItems), no item id twice
}
```
**What & why**
- **`NewItemSchema` is built from `CreateItemSchema`**, not copied. Name, category and "at least one colour"
  are the same rules as for a normal item. If those rules change, new items follow automatically.
- **An AI suggestion is still untrusted** by the time it comes back from the client, which could have edited
  it. So `newItems` are validated like any item: a colour outside `COLORS` gives a 400 with the field
  `newItems.0.colors.0`.
- **`checkPieces`** counts both lists together. The database trigger from step 1 allows at most 10 items per
  outfit, so 7 existing + 4 new items must be refused before anything is uploaded.
- `CreateDailyLookSchema` and the new `CreateOutfitFromPhotoSchema` (in `outfit.ts`, reusing
  `CreateOutfitSchema.shape.name` and `.occasion`) both use these fields.

### 18.3 `ai.ts`: new answer schemas
```ts
export const PHOTO_TYPES = ["PERSON_WEARING", "FLAT_LAY", "OTHER"] as const;

export const AiGarmentsAnswerSchema = z.object({
  photoType: z.enum(PHOTO_TYPES).describe("PERSON_WEARING: ...; FLAT_LAY: ...; OTHER: anything else"),
  garments: z.array(z.object({
    name, category, colors, styles, seasons, description, confidence   // a ready-to-create item
  })),
});

export const AiMatchAnswerSchema = z.object({
  matches: z.array(z.object({ itemId: z.number().int(), confidence: z.number() })),
  unmatchedGarments: z.array(z.number().int()).describe("Numbers of the garments from the list that match NO candidate"),
});
```
**What & why**
- **`photoType` instead of `hasPerson`.** A yes/no question can't express "it's a flat-lay". Each feature now
  decides which types it accepts: Daily Looks accept `PERSON_WEARING`, and outfit-from-photo accepts
  `PERSON_WEARING` or `FLAT_LAY`.
- **Step (a) describes each piece completely** (name, colours, styles, seasons). Step (b) no longer repeats the
  unmatched pieces: it only returns their **numbers**. The suggestion text therefore comes from one place, and
  step (b)'s output is a few dozen tokens.
- The lenient `GarmentsSchema` cleans every field as before (invalid enum values dropped, text trimmed and
  cut, confidence clamped). An empty name falls back to the description.

---

## 19. One analysis for two features (`server/src/ai/outfit-analysis.service.ts`)

```ts
export interface AnalysisOptions {
  task: "daily-look" | "outfit-photo";   // label for the cost logs
  accept: PhotoType[];                   // which photo types this feature accepts
  rejectMessage: string;                 // 400 message otherwise
}

async analyze(userId: number, photo: Buffer, options: AnalysisOptions): Promise<OutfitAnalysis> {
  // (a) pieces
  const { photoType, garments } = GarmentsSchema.parse(garmentsAnswer);
  if (!options.accept.includes(photoType) || garments.length === 0) {
    throw new BadRequestException(options.rejectMessage);
  }
  // candidates, then (b)
  for (const item of candidates) {
    const label = `Candidate id ${item.id}: ${item.category}, ${JSON.stringify(item.name)}, colors ${item.colors.join("/")}`;
    if (this.uploads.isCloudinaryUrl(item.imageUrl)) {
      content.push({ type: "text", text: label },
                   { type: "image", source: { type: "url", url: this.uploads.resizedUrl(item.imageUrl, THUMBNAIL_SIZE) } });
    } else {
      content.push({ type: "text", text: `${label} (no photo: judge from this description only)` });
    }
  }
  ...
  return { matches, unmatched: this.toUnmatched(garments, parsed.unmatchedGarments) };
}
```
The two callers differ only in their options:
```ts
// DailyLooksController: a Daily Look must show the user wearing the outfit
this.analysis.analyze(userId, photo.buffer, { task: "daily-look", accept: ["PERSON_WEARING"],
  rejectMessage: "We couldn't see a person wearing clothes in this photo" });

// AiController, POST /api/ai/outfit-photo/analyze: a flat-lay is fine too
this.analysis.analyze(userId, photo.buffer, { task: "outfit-photo", accept: ["PERSON_WEARING", "FLAT_LAY"],
  rejectMessage: "We couldn't see an outfit or clothing pieces in this photo" });
```
**What & why**
- **No duplicated code.** The two-step logic, candidate picking, id filtering and error handling exist once.
  The service moved from `daily-looks/` to `ai/` and is exported by `AiModule`, because it's no longer specific
  to Daily Looks.
- **One prompt for both photo types.** It describes the rule for each case ("for PERSON_WEARING, what the
  person is wearing; for FLAT_LAY, every piece shown"), so the analysis itself is identical and only the
  acceptance differs.
- **Text-only candidates (point 5).** An item without a photo is still sent to step (b) as one line of text:
  id, category, name and colours. The prompt tells Claude to match such a candidate only if it clearly fits,
  and with a lower confidence. Items with a non-Cloudinary URL (which Claude couldn't download) are sent the
  same way instead of being skipped.
- **`toUnmatched`** turns the numbers from step (b) back into the step (a) pieces and drops any piece without a
  valid colour, because an item needs at least one.
- **The rate limit applies to both** analyse endpoints, through the same `AiRateLimitGuard` and the shared
  `AiRateLimiter`.

**Example (real run):**
- The first analysis of a street photo matched the blazer and shoes and suggested "Burgundy chino trousers",
  "Light striped shirt" and "Pink socks".
- After those were posted as new items, a second analysis of the same photo matched all three **photo-less**
  items (0.65, 0.6, 0.6), and `unmatched` was empty.

**Differs from typical:** most apps would write a second, slightly different service for the new feature.
Here the difference is data (`AnalysisOptions`), not code.

---

## 20. Creating items without a photo (`ItemsService.createWithoutPhoto`)

```ts
/**
 * Why not cut the piece out of the uploaded photo and use that as the item's photo? Because
 * that photo is PRIVATE (a selfie, or an outfit cover with authenticated delivery and expiring
 * signed links) while clothing photos are PUBLIC URLs that anyone holding them can open. A crop
 * would copy part of a private picture (possibly the user's body or face) into a public file,
 * so new items simply have no photo until the user chooses one.
 */
async createWithoutPhoto(userId: number, items: NewItemDto[], db: Db = this.prisma) {
  const created = [];
  for (const { confidence: _confidence, ...item } of items) {
    created.push(await db.clothingItem.create({ data: { ...item, imageUrl: null, userId } }));
  }
  return created;
}
```
**What & why**
- **Never crop the private photo (point 4).** It would be the obvious shortcut, and it would quietly break the
  privacy model of section 6: a piece of a private selfie would end up as a public URL. The comment explains
  this where the decision is made.
- **`db: Db`**: the caller passes its transaction client, so the new items are created inside the caller's
  transaction and disappear if it rolls back. `Db` moved to `prisma/db.ts`, because items, outfits, wears and
  Daily Looks all use it now.
- **One by one, not `createMany`**: there are at most 10, and the returned items must line up with the input so
  that each one's AI `confidence` reaches the right `PostItem`.
- `confidence` belongs to the post (how sure the AI was in *that* photo), not to the item, so it's removed here.

---

## 21. Daily Looks with new items (`DailyLooksService.create`)

```ts
// inside the existing transaction, before the outfit is created
const newItems = await this.items.createWithoutPhoto(userId, dto.newItems, tx);
const itemIds = [...dto.itemIds, ...newItems.map((item) => item.id)];
const confidences = [
  ...dto.itemIds.map((_, i) => dto.confidences?.[i] ?? 1),
  ...dto.newItems.map((item) => item.confidence),
];

// An outfit with EXACTLY these items. With new items there can be none (they did not exist a moment ago).
const existing = newItems.length > 0 ? undefined : (await tx.outfit.findMany(...)).find(...);
```
**What & why**
- **The same transaction** now runs: new items → outfit → wear → post → post items. If any step fails, the new
  items are rolled back too, and the selfie is deleted (unchanged compensation).
- **Wear counts work automatically.** The new items are in the outfit before the wear is logged, so the step 1
  trigger gives them `wearCount: 1` and `lastWornAt` = that day.
- **Skipping the "reuse an outfit" search** when there are new items: an existing outfit can't contain items
  created a moment ago.
- The response's `look` gains `newItemIds`, next to `outfitReused`, so the UI can offer "add a photo".

---

## 22. Outfit from a photo (`OutfitsService.createFromPhoto`, `POST /api/outfits/from-photo`)

```ts
async createFromPhoto(userId: number, photo: Buffer, dto: CreateOutfitFromPhotoDto) {
  const jpeg = await preparePrivatePhoto(photo);
  await this.assertOwnsItems(userId, dto.itemIds);            // fail fast, before spending an upload

  const coverImagePublicId = await this.uploads.uploadPrivateImage(jpeg, userId, "outfits");
  try {
    const { outfit, newItemIds } = await this.prisma.$transaction(async (tx) => {
      await this.assertOwnsItems(userId, dto.itemIds, tx);
      const newItems = await this.items.createWithoutPhoto(userId, dto.newItems, tx);
      const itemIds = [...dto.itemIds, ...newItems.map((item) => item.id)];
      const outfit = await tx.outfit.create({
        data: { userId, name: dto.name, occasion: dto.occasion ?? null, coverImagePublicId,
                clothingItems: { create: itemIds.map((clothingItemId) => ({ clothingItemId })) } },
        include: outfitInclude,
      });
      return { outfit, newItemIds: newItems.map((item) => item.id) };
    }, { maxWait: 10000, timeout: 15000 });
    return { outfit: this.toResponse(outfit), newItemIds };
  } catch (error) {
    await this.uploads.deletePrivateImages([coverImagePublicId]);   // rolled back: the cover must go too
    throw error;
  }
}
```
**What & why**
- **The same pattern as posting a Daily Look**:
  1. Validate cheaply.
  2. Upload outside the transaction, because it's slow.
  3. Write everything in one transaction.
  4. On failure, delete the uploaded photo.
- **No AI call** in this endpoint: the analysis happened before, and the user confirmed the pieces. So there are
  no AI guards here, it works without a key, and it doesn't use the hourly limit.
- **An outfit only.** No wear and no Daily Look are created. A photo of an outfit isn't a record of wearing it,
  so the new items start with `wearCount: 0`.
- **Multipart `occasion`**: an empty form field arrives as `""`, which the schema turns into "no occasion".

**Example (real run, flat-lay):** `itemIds: [191]` plus two suggestions → 201, an outfit with 3 items (2 of
them without a photo), a signed `coverImageUrl`, and `newItemIds: [199, 200]`.

---

## 23. Private outfit covers

### 23.1 `UploadsService`: one set of methods for every private photo
```ts
export type PrivateFolder = "looks" | "outfits";
uploadPrivateImage(buffer, userId, folder: PrivateFolder): Promise<string>   // authenticated delivery
privateImageUrl(publicId, ttlSeconds = PRIVATE_URL_TTL_SECONDS): string      // signed, expires in 15 min
deletePrivateImages(publicIds: (string | null | undefined)[]): Promise<void> // skips null, never throws
```
**What & why:** selfies and covers need exactly the same protection, so the three Daily Look methods became
generic ones with a `folder` parameter instead of being copied. `deletePrivateImages` skips `null`, so callers
can pass an optional cover without an `if`.

### 23.2 REST responses
```ts
toResponse(outfit: OutfitWithItems) {
  const { clothingItems, coverImagePublicId, ...rest } = outfit;
  return {
    ...rest,
    coverImageUrl: coverImagePublicId ? this.uploads.privateImageUrl(coverImagePublicId) : null,
    items: clothingItems.map((link) => link.clothingItem),
  };
}
```
**What & why:** every REST outfit response (create, list, get, update, from-photo, cover) goes through this one
method. It **removes** the public id and **adds** a freshly signed link, so a Cloudinary id never reaches
the client.

### 23.3 Replacing and deleting
```ts
// PUT /api/outfits/:id/cover
const { coverImagePublicId: oldCover } = await this.findOwned(userId, id);   // 404 for another user's outfit
const coverImagePublicId = await this.uploads.uploadPrivateImage(jpeg, userId, "outfits");
outfit = await this.prisma.outfit.update({ where: { id }, data: { coverImagePublicId }, include: outfitInclude });
// (if the update fails, the NEW image is deleted)
await this.uploads.deletePrivateImages([oldCover]);                        // only after the DB points to the new one

// DELETE /api/outfits/:id
await this.uploads.deletePrivateImages([coverImagePublicId, ...posts.map((post) => post.imagePublicId)]);
```
**What & why**
- **The old cover is deleted last.** If the database update failed after the old image had already been
  deleted, the outfit would point to a missing photo.
- **Deleting an outfit** now deletes its cover as well as its Daily Look selfies, using the same "read the ids
  first, delete the files after the rows" rule as section 12.
- `PUT /api/outfits/:id/cover` was added so "replace the cover" has a real entry point. It also lets the UI put
  a cover on an outfit that was created without one.

---

## 24. GraphQL: `hasPhoto`, `coverImageUrl`, `itemsWithoutPhoto`

```ts
// items/clothing-item.resolver.ts (new)
@Resolver(() => ClothingItem)
export class ClothingItemResolver {
  @ResolveField(() => Boolean) hasPhoto(@Parent() item: ClothingItem) { return item.imageUrl !== null; }
}

// outfits/outfits.resolver.ts
@ResolveField(() => String, { nullable: true })
coverImageUrl(@Parent() outfit: OutfitParent): string | null {
  if (outfit.coverImageUrl !== undefined) return outfit.coverImageUrl;   // already signed by the service
  return outfit.coverImagePublicId ? this.uploads.privateImageUrl(outfit.coverImagePublicId) : null;
}
```
Schema changes in `schema.gql`:
- `ClothingItem.imageUrl` changed from `String!` to `String`.
- New fields: `ClothingItem.hasPhoto: Boolean!`, `Outfit.coverImageUrl: String`, and
  `WardrobeStats.itemsWithoutPhoto: Int!`.

**What & why**
- **`hasPhoto` is computed**, not stored: it's simply `imageUrl !== null`. A resolver for the `ClothingItem` type
  adds it wherever an item appears (`Outfit.items`, `DailyLook.items`, `unwornItems`), without changing those
  resolvers.
- **`coverImageUrl` handles both kinds of parent.** Database rows (from `outfits`, `outfit` and the DataLoaders)
  carry the public id, while `setFavorite` reuses the REST update and gets an already-signed URL.
- **`itemsWithoutPhoto`** comes straight from the view (section 17), so the model only needed one field.

---

## 25. Testing, real costs and endpoint counts

### 25.1 What was tested
**Regression:** the REST smoke test was identical except for the new `"coverImageUrl": null` on outfits, and
the GraphQL suite passed in full.

**New end-to-end test:** 51 checks against a local server with real Claude calls and real Cloudinary uploads,
all passing:

| Area | Checks |
|---|---|
| Items created manually without a photo | 201 with `imageUrl: null`; GET works; `""` is still rejected; `itemsWithoutPhoto` = 1 |
| Daily Look with new items | Analysis returns ready-to-create suggestions; posting with `newItems` creates them without a photo; they're in the outfit, the wear and the post with the AI's confidence; `wearCount` 1 and `lastWornAt` today; `itemsWithoutPhoto` + 3 |
| Photo-less items in a later analysis | Matched as text-only candidates (3 of 3) |
| Adding a photo later | PATCH `imageUrl` → `hasPhoto: true`, `itemsWithoutPhoto` − 1 |
| Outfit photo analysis | Flat-lay accepted (the notebook in it was ignored); a person photo accepted too; Daily Look analysis rejects the flat-lay |
| Outfit from photo | 201, new items linked, public id hidden, no wear and no Daily Look, new items unworn, exactly one cover uploaded |
| Cover privacy | The signed URL serves the image; the plain authenticated URL gives 401, the plain public URL 404, an expired link 401 and a tampered signature 401 |
| Cover lifecycle | PUT replaces it (the old image is gone from Cloudinary); DELETE of the outfit deletes the cover and keeps the items |
| Transaction failure | A NUL character in a new item's name passes Zod but fails in Postgres **inside** the transaction. For both outfit-from-photo and Daily Looks, nothing was saved and the uploaded photo was deleted |
| Ownership | Another user's item (from-photo → 400 before any upload; Daily Look → 400); another user's outfit cover → 404; another user's photo-less item → 404; GraphQL → `NOT_FOUND` |
| Validation | No pieces → 400; a colour outside the enum in `newItems` → 400; no photo → 400 |

The test users, their items and all their Cloudinary images were deleted afterwards, and the database is back
to its earlier counts.

**Findings:**
- **One weak match.** On the flat-lay, a photo-less "Light striped shirt" (known only by its name and colours)
  was matched to a different striped top, with confidence **0.45**. Text-only candidates are weaker evidence by
  nature. The UI should pre-tick only matches of 0.6 or more (`ai-examples.md`, section 8).
- **NUL characters gave a 500 (now fixed).** PostgreSQL text can't contain a NUL character (`\u0000`), so
  such input crashed the query with a 500. This was already true for `POST /api/items` before this step.
  - **Fix:** `shared/src/schemas/text.ts` adds `text()`, `email()` and `url()`, which reject NUL with
    400 "Invalid characters". Every text field that reaches the database now uses them, in REST and GraphQL
    (auth, items, the search filter, outfits, wear notes, Daily Look captions and `newItems`).
  - **Why `url()` too:** `z.url()` on its own accepts a NUL character.
  - **Tested:** 20 NUL inputs, all rejected with 400 or GraphQL `BAD_USER_INPUT`, plus 4 checks that valid
    input still works.
  - **The test above still covers the rollback:** the transaction-failure test used this bug to fail inside the
    transaction. That rollback-and-cleanup path was verified before the fix, and it stays the same for any
    other database error.

### 25.2 Real costs (Claude Sonnet 5.5)
| Call | Cost |
|---|---|
| One analysis of a 400 px person photo (2 calls) | ~$0.013 (step (a) ~$0.009, step (b) ~$0.004) |
| One analysis of a 1280 px flat-lay (2 calls) | $0.0155 |
| A rejected photo (step (a) only) | $0.0098 |
| The whole test (13 Claude calls over 2 runs) | about $0.09 |

Step (a) costs about twice as much as in Part 1, because it now writes a full item description per piece. In
exchange, the suggestions need no extra call. Real phone photos are larger, at about $0.02–0.035 per analysis.

### 25.3 Endpoint counts
| | Before Part 2 | After |
|---|---|---|
| REST routes (including `/api/health` and `/api/db-check`) | 21 | **24** (+ `POST /api/ai/outfit-photo/analyze`, `POST /api/outfits/from-photo`, `PUT /api/outfits/:id/cover`) |
| GraphQL operations | 12 (7 queries, 5 mutations) | **12** (unchanged; 3 new fields) |
| GraphQL share of all endpoints | 12 / 33 = 36% | 12 / 36 = **33%** (requirement: at least 25%) |
