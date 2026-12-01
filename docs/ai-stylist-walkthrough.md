# AI Stylist walkthrough

The AI feature of STYLED, built on the Claude API (Anthropic). It has two parts:

- **Auto-tagging**: the user uploads a photo of a clothing item, and Claude suggests its name, category,
  styles, colours and seasons, which pre-fill the "add item" form.
- **Daily Looks**: the user takes an outfit-of-the-day selfie, Claude recognises which wardrobe items they
  are wearing, and the user confirms and posts it. Posting also logs a wear, so the wear statistics from the
  database step stay correct. Looks are private for now.

The changes follow the path a request takes:

1. Packages and environment
2. Shared Zod schemas: strict and lenient
3. `AiService`: the only code that talks to Claude
4. Rate limiting and guards
5. Feature 1: auto-tagging
6. Uploads: shared upload rules and private selfies
7. Preparing a selfie (`look-photo.ts`)
8. Feature 2a: analysing a selfie (`LookAnalysisService`)
9. Feature 2b: posting a look (`DailyLooksService.create`)
10. GraphQL for Daily Looks
11. Database: tables, constraints and triggers
12. Deleting things: photos follow their rows
13. Modules
14. Security summary
15. Testing and real costs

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

The same pattern is used for the Daily Look steps: `AiGarmentsAnswerSchema` with `GarmentsSchema`, and
`AiMatchAnswerSchema` with `MatchSchema`. A garment without a valid category is dropped, because it can't be
compared to the wardrobe.

**Differs from typical:** most tutorials do `JSON.parse(answer)` and use the result directly, or validate it
with the same strict schema, which throws on the first odd value.

### 2.3 `shared/src/schemas/daily-look.ts`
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
```ts
uploadLook(buffer: Buffer, userId: number): Promise<string> {
  // folder styled/users/<id>/looks, type "authenticated", format jpg → resolves with the public_id
}

lookUrl(publicId: string, ttlSeconds = LOOK_URL_TTL_SECONDS /* 15 min */): string {
  return cloudinary.utils.private_download_url(publicId, "jpg", {
    type: "authenticated", resource_type: "image",
    expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
}

async deleteLooks(publicIds: string[]): Promise<void> { /* destroy each; log failures, never throw */ }
isOwnImageUrl(url: string, userId: number): boolean { /* https, our cloud, /image/upload/, user's folder */ }
isCloudinaryUrl(url: string): boolean { /* public image of our cloud */ }
resizedUrl(url: string, maxSize: number): string {
  return url.replace("/image/upload/", `/image/upload/c_limit,w_${maxSize},h_${maxSize},q_auto,f_jpg/`);
}
```
**What & why**
- **Selfies are private.** Clothing photos are public (`type: "upload"`): anyone with the URL can see them,
  which is fine for a photo of a shirt. A selfie is a photo of a person, so it's uploaded with
  **authenticated delivery** and has **no** public URL at all.
- **Signed, expiring links.** `lookUrl` signs a download link that stops working after 15 minutes. If the link
  leaks (copied into a chat, left in browser history), it soon becomes useless. Signing is a local
  computation with the API secret, so it costs no network call.
- **Only the public id is stored** (`OutfitPost.imagePublicId`), never a URL, because a URL would expire.
  Every read generates a fresh link.
- **`deleteLooks` never throws.** It runs **after** a database delete succeeded. If Cloudinary is down, the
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

## 7. Preparing a selfie (`server/src/daily-looks/look-photo.ts`)

```ts
const MAX_SIDE = 1568;

export async function prepareLookPhoto(buffer: Buffer): Promise<Buffer> {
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

## 8. Feature 2a: analysing a selfie (`server/src/daily-looks/look-analysis.service.ts`)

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

`POST /api/ai/daily-look` (multipart: `photo`, `itemIds`, optional `confidences`, `caption`, `wornOn`) → 201
`{ look }`. **No AI call happens here**: the user already confirmed the items. So this endpoint has no AI
guards, works without a key and doesn't count against the limit.

```ts
async create(userId: number, photo: Buffer, dto: CreateDailyLookDto) {
  const jpeg = await prepareLookPhoto(photo);
  const today = new Date().toISOString().slice(0, 10);
  const day = dto.wornOn ?? today;

  // 1. Fail fast, before spending an upload
  await this.assertOwnsItems(userId, dto.itemIds, this.prisma);
  await this.assertNoLookThatDay(userId, day, today);

  // 2. Upload the selfie (slow, so OUTSIDE the transaction)
  const imagePublicId = await this.uploads.uploadLook(jpeg, userId);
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
    await this.uploads.deleteLooks([imagePublicId]);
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

  @ResolveField(() => String) imageUrl(@Parent() look) { return this.uploads.lookUrl(look.imagePublicId); }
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
  providers: [AiService, AiRateLimiter, AiConfiguredGuard, AiRateLimitGuard, TaggingService],
  exports: [AiService, AiRateLimiter, AiConfiguredGuard, AiRateLimitGuard],
})
export class AiModule {}

// daily-looks/daily-looks.module.ts
@Module({
  imports: [AiModule, UploadsModule, WearsModule],
  controllers: [DailyLooksController],
  providers: [DailyLooksService, LookAnalysisService, DailyLooksResolver],
})
export class DailyLooksModule {}
```
**What & why**
- **`AiModule`** owns the Claude client and the limiter. It **exports** them, so `DailyLooksModule` uses the
  *same* `AiRateLimiter` instance. Tagging and analysis therefore share one budget of 20 per hour.
- **`DailyLooksModule`** reuses `WearsService` (wear logging) and `UploadsService` (photos) instead of
  duplicating them. `UploadsModule` now exports `UploadsService` for that.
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
