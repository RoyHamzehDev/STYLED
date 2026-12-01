# STYLED AI Stylist: demo requests

Two features:
- **auto-tagging**, which suggests the details of a clothing photo
- **Daily Looks**, outfit-of-the-day selfies that are private for now

REST handles everything that sends a file; GraphQL handles reading, editing and deleting Daily Looks.

## Setup

In `server/.env`:

```
ANTHROPIC_API_KEY=sk-ant-...        # optional: without it the AI endpoints answer 503
AI_MODEL=claude-sonnet-5-5          # optional, this is the default
AI_RATE_LIMIT_PER_HOUR=20           # optional, AI requests per user per hour (default 20)
```

Every request needs a token from `POST /api/auth/login` (see `graphql-examples.md`):

```
Authorization: Bearer <token>
```

In Postman, set this once on the collection (**Authorization → Bearer Token**) and every request below inherits it.

---

## 1. Auto-tagging: `POST /api/ai/tag-item`

First upload the photo with `POST /api/uploads/image` (form-data, key `image`, type File). Then send the
returned URL. Only images uploaded by the logged-in user are accepted.

**Postman:** Body → raw → JSON

```json
{ "imageUrl": "https://res.cloudinary.com/<cloud>/image/upload/v1764420000/styled/users/12/abc123.jpg" }
```

**200**

```json
{
  "suggestion": {
    "name": "Chevron knit sweater",
    "category": "TOP",
    "styles": ["CASUAL", "BOHEMIAN"],
    "colors": ["ORANGE", "WHITE"],
    "seasons": ["FALL", "WINTER"],
    "confidence": 0.92
  }
}
```

Nothing is saved. The client pre-fills the "add item" form with the suggestion, and the user corrects
it and submits `POST /api/items` as usual.

curl:

```bash
curl -s -X POST http://localhost:4000/api/ai/tag-item \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"imageUrl":"https://res.cloudinary.com/<cloud>/image/upload/.../styled/users/12/abc123.jpg"}'
```

---

## 2. Daily Look: analyse the selfie, `POST /api/ai/daily-look/analyze`

**Postman:** Body → form-data → key `photo`, type **File**, a JPEG/PNG/WEBP of at most 5 MB.
Nothing is stored.

**200**

```json
{
  "matches": [
    { "item": { "id": 41, "name": "Chevron sweater", "category": "TOP", "imageUrl": "...", "wearCount": 3, "...": "..." }, "confidence": 0.94 },
    { "item": { "id": 43, "name": "Suede knee boots", "category": "FOOTWEAR", "...": "..." }, "confidence": 0.81 }
  ],
  "unmatched": [
    { "category": "BOTTOM", "description": "light grey cotton shorts" }
  ]
}
```

- `matches` are wardrobe items the AI thinks are worn, best first.
- `unmatched` are garments in the photo that aren't in the wardrobe yet, which the UI can offer to add.

curl:

```bash
curl -s -X POST http://localhost:4000/api/ai/daily-look/analyze \
  -H "Authorization: Bearer $TOKEN" -F "photo=@selfie.jpg"
```

## 3. Daily Look: post it, `POST /api/ai/daily-look`

**Postman:** Body → form-data:

| Key | Type | Value |
|---|---|---|
| `photo` | File | the same selfie |
| `itemIds` | Text | `[41, 43]` (a JSON array: the items the user confirmed) |
| `confidences` | Text | `[0.94, 0.81]` (optional, same order; items added by hand count as 1) |
| `caption` | Text | `Lake day` (optional, at most 300 characters) |
| `wornOn` | Text | `2026-11-29` (optional, default today) |

**201**

```json
{
  "look": {
    "id": 7,
    "caption": "Lake day",
    "postedOn": "2026-11-29",
    "visibility": "PRIVATE",
    "outfitId": 47,
    "wearId": 26,
    "createdAt": "2026-11-29T21:36:15.000Z",
    "updatedAt": "2026-11-29T21:36:15.000Z",
    "imageUrl": "https://api.cloudinary.com/v1_1/<cloud>/image/download?...&expires_at=...&signature=...",
    "outfit": { "id": 47, "name": "Look of 29 Nov 2026" },
    "wear": { "id": 26, "wornOn": "2026-11-29" },
    "items": [{ "confidence": 0.94, "item": { "id": 41, "name": "Chevron sweater", "...": "..." } }],
    "outfitReused": false
  }
}
```

- `outfitReused: true` means an outfit with exactly these items already existed and was used.
- `imageUrl` works for 15 minutes. Ask again (for example through `myDailyLooks`) for a fresh one.
- This endpoint makes no AI call, so it works without an API key and doesn't count against the AI limit.

curl:

```bash
curl -s -X POST http://localhost:4000/api/ai/daily-look \
  -H "Authorization: Bearer $TOKEN" \
  -F "photo=@selfie.jpg" -F "itemIds=[41,43]" -F "confidences=[0.94,0.81]" -F "caption=Lake day"
```

## REST errors

| Situation | Status | Body |
|---|---|---|
| No `ANTHROPIC_API_KEY` (tag-item, analyze) | 503 | `{ "message": "AI features are not configured" }` |
| More than the hourly AI limit | 429 | `{ "message": "Too many AI requests, try again later" }`, plus a `Retry-After` header in seconds |
| Image URL from another host or user | 400 | `{ "message": "Use an image uploaded to STYLED" }` |
| Missing photo, or not jpeg/png/webp | 400 | `{ "message": "Attach a JPEG, PNG or WEBP image in the 'photo' field" }` |
| File that is not really an image | 400 | `{ "message": "This file is not a valid JPEG, PNG or WEBP image" }` |
| Over 5 MB | 400 | `{ "message": "Image must be 5 MB or smaller" }` |
| No person or no clothing in the selfie | 400 | `{ "message": "We couldn't see a person wearing clothes in this photo" }` |
| AI gave nothing usable twice (tag-item) | 502 | `{ "message": "Couldn't analyse this image, please fill the details in manually" }` |
| Claude API error (details only in the server log) | 502 / 503 | `"The AI stylist could not process this request"` / `"The AI stylist is busy, please try again in a minute"` |
| Another user's item in `itemIds` | 400 | `{ "message": "One or more items were not found" }` |
| Second look the same day | 409 | `{ "message": "You already posted a look today" }` (or `"... for that day"` for another date) |
| `wornOn` more than 1 day ahead | 400 | `{ "message": "The wear date cannot be in the future" }` |
| Invalid fields | 400 | `{ "errors": [{ "field": "itemIds", "message": "..." }] }` |

---

## 4. GraphQL (Apollo Sandbox at `http://localhost:4000/graphql`)

### My Daily Looks with everything nested

Each nested field is batched by a DataLoader.

```graphql
query MyLooks($limit: Int) {
  myDailyLooks(limit: $limit) {
    id
    postedOn
    caption
    visibility
    imageUrl
    outfit { id name }
    wear { id wornOn }
    items { confidence item { id name category wearCount } }
  }
}
```

```json
{ "limit": 10 }
```

### One look

```graphql
query Look($id: Int!) {
  dailyLook(id: $id) { postedOn caption imageUrl items { confidence item { name } } }
}
```

```json
{ "id": 7 }
```

### Edit or clear the caption

```graphql
mutation Caption($id: Int!, $caption: String) {
  updateDailyLook(id: $id, caption: $caption) { id caption updatedAt }
}
```

```json
{ "id": 7, "caption": "Windy but worth it" }
```

Send `"caption": null` or `""` to remove it.

### Delete a look

This also deletes its photo and the wear it logged, and the database triggers lower `wearCount`.

```graphql
mutation Delete($id: Int!) {
  deleteDailyLook(id: $id)
}
```

```json
{ "id": 7 }
```

Errors follow the usual format: another user's look → `NOT_FOUND` "Daily Look not found", a caption over
300 characters → `BAD_USER_INPUT` with `extensions.errors`, no token → `UNAUTHENTICATED`.

---

## Cost per AI call

The server logs every call with its real token usage and cost:
`[AI] tag-item#1: claude-sonnet-5-5 in=1420 out=180 ≈ $0.0046`.

### Measured (real test run, 1 Dec 2026, Claude Sonnet 5.5 at $2 / $10 per million input/output tokens)

| Call | Input tokens | Output tokens | Cost |
|---|---|---|---|
| tag-item (one clothing photo) | 1,386 | 101 | **$0.0038** |
| Daily Look analysis, step (a): garments | 1,136 | 212 | $0.0044 |
| Daily Look analysis, step (b): matching against 6 wardrobe items | 1,340 | 134 | $0.0040 |
| **one Daily Look analysis (a + b, 2 calls)** | | | **$0.0084** |
| "no person" check (step (a) only, the request stops there) | 1,106 | 19 | $0.0024 |

The test photos were small (about 400 px), and real phone selfies are larger, so they cost more. An image
costs about width × height / 750 input tokens:
- A selfie is resized to at most 1568 px, which is about 2,500 tokens, and it is sent in both steps.
- Step (b) adds up to 20 wardrobe thumbnails of 320 px, about 140 tokens each.
- With real selfies and a full wardrobe, expect roughly **$0.015–0.03 per Daily Look analysis** and about
  $0.005 per tag-item call. Tag-item costs twice that if it has to retry.

With the default limit (20 AI requests per user per hour), one user can spend at most about $0.60 per hour.
