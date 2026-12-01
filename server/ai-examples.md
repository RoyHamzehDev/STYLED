# STYLED AI Stylist: demo requests

Three features:
- **auto-tagging**, which suggests the details of a clothing photo
- **Daily Looks**, outfit-of-the-day selfies that are private for now
- **outfit from a photo**, which turns a photo of an outfit (worn, or laid out flat) into a saved outfit with
  a private cover photo

Daily Looks and outfit-from-photo share the same two-step analysis. Pieces that aren't in the wardrobe yet come
back as ready-to-create suggestions and are saved as **items without a photo** (`imageUrl: null`). The user adds
a photo later.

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
    {
      "category": "BOTTOM",
      "description": "Dark burgundy slim chinos with a tapered leg.",
      "suggestion": {
        "name": "Burgundy chino trousers", "category": "BOTTOM", "colors": ["BROWN", "RED"],
        "styles": ["CASUAL"], "seasons": [], "confidence": 0.85
      }
    }
  ]
}
```

- `matches` are wardrobe items the AI thinks are worn, best first. Items **without a photo** can be matched
  too: they're compared by name, category and colours only, so their confidence is lower.
- `unmatched` are pieces in the photo that aren't in the wardrobe yet. `suggestion` is validated against our
  enums and ready to create: send it back unchanged in `newItems` (section 3). A piece without any valid
  colour is left out, because an item needs at least one.
- A photo without a person wearing clothes (including a flat-lay) → 400. Use the outfit-photo analysis
  (section 4) for flat-lays.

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
| `confidences` | Text | `[0.94, 0.81]` (optional, same order as itemIds; items added by hand count as 1) |
| `newItems` | Text | optional JSON array of `suggestion` objects from `unmatched`, for example `[{"name":"Burgundy chino trousers","category":"BOTTOM","colors":["BROWN","RED"],"styles":["CASUAL"],"seasons":[],"confidence":0.85}]` |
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
    "items": [
      { "confidence": 0.94, "item": { "id": 41, "name": "Chevron sweater", "...": "..." } },
      { "confidence": 0.85, "item": { "id": 52, "name": "Burgundy chino trousers", "imageUrl": null, "wearCount": 1, "...": "..." } }
    ],
    "outfitReused": false,
    "newItemIds": [52]
  }
}
```

- `itemIds` may be empty when `newItems` are sent, but there must be 1 to 10 pieces in total.
- `newItems` are created **without a photo** in the same transaction as the outfit, the wear and the post.
  Each one's `confidence` (from the AI suggestion) is stored on the post. Because the look logs a wear, each new
  item starts with `wearCount: 1`.
- `newItemIds` are the ids of the items just created. The UI can then ask "add a photo?".
- `outfitReused: true` means an outfit with exactly these items already existed and was used. With new items
  it's always `false`.
- `imageUrl` works for 15 minutes. Ask again (for example through `myDailyLooks`) for a fresh one.
- This endpoint makes no AI call, so it works without an API key and doesn't count against the AI limit.

curl:

```bash
curl -s -X POST http://localhost:4000/api/ai/daily-look \
  -H "Authorization: Bearer $TOKEN" \
  -F "photo=@selfie.jpg" -F "itemIds=[41,43]" -F "confidences=[0.94,0.81]" -F "caption=Lake day" \
  -F 'newItems=[{"name":"Burgundy chino trousers","category":"BOTTOM","colors":["BROWN","RED"],"confidence":0.85}]'
```

## 4. Outfit from a photo: analyse, `POST /api/ai/outfit-photo/analyze`

**Postman:** Body → form-data → key `photo`, type **File**. The same analysis and response as section 2, but
**a flat-lay is accepted too** (pieces laid out without a person), as well as a person wearing the outfit.
Nothing is stored. Counts toward the AI limit.

**200** (a real flat-lay: striped top, green skirt, sneakers and a notebook, which was correctly ignored)

```json
{
  "matches": [{ "item": { "id": 191, "name": "Light striped shirt", "...": "..." }, "confidence": 0.45 }],
  "unmatched": [
    { "category": "BOTTOM", "description": "...", "suggestion": { "name": "Dark green pleated skirt", "category": "BOTTOM", "colors": ["GREEN", "BLACK"], "styles": [], "seasons": [], "confidence": 0.85 } },
    { "category": "FOOTWEAR", "description": "...", "suggestion": { "name": "White mesh sneakers", "category": "FOOTWEAR", "colors": ["WHITE", "BLACK", "NUDE"], "styles": [], "seasons": [], "confidence": 0.92 } }
  ]
}
```

A photo with no outfit → 400 `"We couldn't see an outfit or clothing pieces in this photo"`.

The 0.45 match above is a **wrong guess**: a photo-less "Light striped shirt", known only by its name and
colours, matched against a differently cut striped top. Low-confidence matches should therefore be shown to
the user unticked (section 8).

## 5. Outfit from a photo: save it, `POST /api/outfits/from-photo`

**Postman:** Body → form-data:

| Key | Type | Value |
|---|---|---|
| `photo` | File | the same photo (it becomes the outfit's private cover) |
| `name` | Text | `Stripes and skirt` |
| `occasion` | Text | optional |
| `itemIds` | Text | `[191]` (the confirmed matches; may be `[]`) |
| `newItems` | Text | the `suggestion` objects to create, without a photo |

**201**

```json
{
  "outfit": {
    "id": 52, "name": "Stripes and skirt", "occasion": null, "isFavorite": false,
    "coverImageUrl": "https://api.cloudinary.com/v1_1/<cloud>/image/download?...&expires_at=...&signature=...",
    "items": [ { "id": 191, "name": "Light striped shirt", "...": "..." },
               { "id": 199, "name": "Dark green pleated skirt", "imageUrl": null, "wearCount": 0, "...": "..." } ]
  },
  "newItemIds": [199, 200]
}
```

- **No AI call**, so it works without a key and doesn't count against the AI limit.
- The order of work: the cover is uploaded privately first, then **one transaction** creates the new items and
  the outfit. If the transaction fails, the uploaded cover is deleted again.
- It creates an outfit only: **no wear and no Daily Look**, so the new items start with `wearCount: 0`.

curl:

```bash
curl -s -X POST http://localhost:4000/api/outfits/from-photo \
  -H "Authorization: Bearer $TOKEN" -F "photo=@flatlay.jpg" -F "name=Stripes and skirt" -F "itemIds=[191]" \
  -F 'newItems=[{"name":"Dark green pleated skirt","category":"BOTTOM","colors":["GREEN","BLACK"],"confidence":0.85}]'
```

### Cover photos

- Every outfit response (REST and GraphQL) has `coverImageUrl`: a signed link that works for 15 minutes, or
  `null` when the outfit has no cover. The Cloudinary id is never exposed.
- The photo is stored with authenticated delivery in `styled/users/<id>/outfits`, so a plain Cloudinary URL
  answers 401 or 404, and so do expired or tampered links.
- **Replace the cover:** `PUT /api/outfits/:id/cover` (form-data `photo`) → `{ outfit }`. The old image is
  deleted from Cloudinary once the outfit points to the new one.
- **Delete the outfit** (`DELETE /api/outfits/:id`): its cover (and its Daily Look selfies) are deleted from
  Cloudinary too. Its items are kept.

## 6. Items without a photo

- `POST /api/items` now accepts a body **without** `imageUrl`. The item is saved with `imageUrl: null`. An empty
  string is still rejected (400 "Invalid image URL"), and a database CHECK enforces the same rule.
- **Add a photo later:** upload it (`POST /api/uploads/image`), then `PATCH /api/items/:id { "imageUrl": "..." }`.
- GraphQL: `ClothingItem.imageUrl` is now nullable, `ClothingItem.hasPhoto` is a Boolean, and
  `wardrobeStats.itemsWithoutPhoto` counts the items that still need one:

```graphql
query { wardrobeStats { totalItems itemsWithoutPhoto } outfits { name coverImageUrl items { name hasPhoto } } }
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
| No outfit or clothing pieces (outfit-photo analyze) | 400 | `{ "message": "We couldn't see an outfit or clothing pieces in this photo" }` |
| No pieces at all (`itemIds` and `newItems` both empty) | 400 | `{ "errors": [{ "field": "itemIds", "message": "Pick at least one item" }] }` |
| More than 10 pieces in total | 400 | `{ "errors": [{ "field": "itemIds", "message": "An outfit can have at most 10 items" }] }` |
| A `newItems` value outside our enums | 400 | `{ "errors": [{ "field": "newItems.0.colors.0", "message": "Invalid option: ..." }] }` |
| Cover of another user's outfit (PUT cover) | 404 | `{ "message": "Outfit not found" }` |
| AI gave nothing usable twice (tag-item) | 502 | `{ "message": "Couldn't analyse this image, please fill the details in manually" }` |
| Claude API error (details only in the server log) | 502 / 503 | `"The AI stylist could not process this request"` / `"The AI stylist is busy, please try again in a minute"` |
| Another user's item in `itemIds` | 400 | `{ "message": "One or more items were not found" }` |
| Second look the same day | 409 | `{ "message": "You already posted a look today" }` (or `"... for that day"` for another date) |
| `wornOn` more than 1 day ahead | 400 | `{ "message": "The wear date cannot be in the future" }` |
| Invalid fields | 400 | `{ "errors": [{ "field": "itemIds", "message": "..." }] }` |
| A NUL character (`\u0000`) in any text field (caption, name, `newItems`...) | 400 | `{ "errors": [{ "field": "caption", "message": "Invalid characters" }] }` |

---

## 7. GraphQL (Apollo Sandbox at `http://localhost:4000/graphql`)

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

### Measured (real test runs, 1 Dec 2026, Claude Sonnet 5.5 at $2 / $10 per million input/output tokens)

| Call | Photo | Input tokens | Output tokens | Cost |
|---|---|---|---|---|
| tag-item | one clothing photo | 1,386 | 101 | **$0.0038** |
| analysis step (a): pieces, as ready-to-create items | 400 px person photo | 1,963 | ~510–550 | ~$0.009 |
| analysis step (b): matching, 3–8 candidates (some text-only) | 400 px person photo | ~1,360–1,600 | ~60–110 | ~$0.0033–0.0043 |
| **one analysis (a + b, 2 calls), person photo** | 400 px | | | **~$0.013** |
| **one analysis (a + b, 2 calls), flat-lay** | 1280 px | 3,164 + 2,530 | 372 + 42 | **$0.0155** |
| rejected photo (step (a) only, e.g. a flat-lay sent to Daily Looks) | 1280 px | 3,164 | 350 | $0.0098 |

- **Step (a) costs more than before** (about $0.009 instead of $0.0044) because it now describes each piece as
  a complete wardrobe item (name, colours, styles, seasons), roughly doubling its output tokens. In exchange,
  the "unmatched" pieces need no extra call to become suggestions.
- **Real phone photos are larger**, so they cost more. A photo is resized to at most 1568 px, which is about
  2,500–3,300 input tokens, and it is sent in both steps. Step (b) adds up to 20 wardrobe thumbnails of 320 px
  (about 140 tokens each). Text-only candidates (items without a photo) cost only a few tokens.
- With real photos and a full wardrobe, expect roughly **$0.02–0.035 per analysis** and about $0.005 per
  tag-item call. Tag-item costs twice that if it has to retry.

With the default limit (20 AI requests per user per hour, shared by all three analysing endpoints), one user can
spend at most about $0.70 per hour.

## 8. Notes for the UI (Redux step)

- Pre-tick matches with a confidence of 0.6 or more, and show lower ones unticked. In the test, the only wrong
  match (a photo-less item) had 0.45.
- Show `unmatched` suggestions as editable "add to wardrobe" rows, ticked by default, and send the ticked ones
  as `newItems`.
- Items with `imageUrl: null` need a placeholder image and an "add photo" action (upload, then PATCH).
