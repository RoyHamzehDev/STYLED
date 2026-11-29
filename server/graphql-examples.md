# STYLED GraphQL API: demo operations

Endpoint: `POST http://localhost:4000/graphql` (the full schema is in [src/schema.gql](src/schema.gql)).

## 1. Get a token

GraphQL uses the same JWT as the REST API. Log in through REST:

```bash
curl -s -X POST http://localhost:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"your-password"}'
# -> { "token": "eyJhbGciOi...", "user": { ... } }
```

## 2. Open the Apollo Sandbox

Start the server (`npm run dev --workspace server`) and open <http://localhost:4000/graphql> in a browser.
In the **Headers** tab add:

```
Authorization: Bearer eyJhbGciOi...
```

Paste an operation below into the editor and its variables into the **Variables** panel.
The Sandbox is always on in development. In production it is on only when `GRAPHQL_PLAYGROUND=true`.

Replace the example ids (`3`, `12`) with ids from your own data. `outfits { id }` lists your outfits,
`wearHistory { id }` lists your wears.

---

## Queries

### All outfits with their items and wears
```graphql
query Outfits {
  outfits {
    id
    name
    occasion
    isFavorite
    items { id name category colors wearCount lastWornAt }
    wears { id wornOn note }
  }
}
```

### Favorites only
```graphql
query Favorites($favoritesOnly: Boolean) {
  outfits(favoritesOnly: $favoritesOnly) { id name isFavorite }
}
```
```json
{ "favoritesOnly": true }
```

### One outfit
```graphql
query Outfit($id: Int!) {
  outfit(id: $id) {
    name
    items { name category imageUrl }
    wears { wornOn note }
  }
}
```
```json
{ "id": 3 }
```

### Wardrobe statistics (from the `WardrobeStats` database view)
```graphql
query Stats {
  wardrobeStats {
    totalItems tops bottoms dresses outerwear footwear accessories other
    totalOutfits favoriteOutfits totalWears
  }
}
```

### Never-worn items (from the `UnwornItems` database view)
```graphql
query Unworn {
  unwornItems { id name category imageUrl createdAt }
}
```

### Recent wears
```graphql
query History($limit: Int) {
  wearHistory(limit: $limit) {
    id
    wornOn
    note
    outfit { name items { name } }
  }
}
```
```json
{ "limit": 10 }
```

---

## Mutations

### Log a wear for today (wornOn left out = today)
Ask for the items' `wearCount` in the same request to watch the database trigger update it.
```graphql
mutation LogToday($outfitId: Int!) {
  logWear(outfitId: $outfitId) {
    id
    wornOn
    outfit { name items { name wearCount lastWornAt } }
  }
}
```
```json
{ "outfitId": 3 }
```

### Log a wear on a given day, with a note
```graphql
mutation LogWear($outfitId: Int!, $wornOn: String, $note: String) {
  logWear(outfitId: $outfitId, wornOn: $wornOn, note: $note) { id wornOn note }
}
```
```json
{ "outfitId": 3, "wornOn": "2026-11-20", "note": "Team dinner" }
```

### Remove a wear (wearCount goes back down)
```graphql
mutation RemoveWear($id: Int!) {
  removeWear(id: $id) {
    wornOn
    outfit { items { name wearCount lastWornAt } }
  }
}
```
```json
{ "id": 12 }
```

### Mark as favorite
```graphql
mutation Favorite($outfitId: Int!, $isFavorite: Boolean!) {
  setFavorite(outfitId: $outfitId, isFavorite: $isFavorite) { id name isFavorite }
}
```
```json
{ "outfitId": 3, "isFavorite": true }
```

---

## Error demos

Every error has a standard `extensions.code`:

| Try this | `extensions.code` | message |
|---|---|---|
| Any operation without the `Authorization` header | `UNAUTHENTICATED` | Missing token |
| `outfit(id: <another user's outfit id>)` | `NOT_FOUND` | Outfit not found |
| `logWear` twice for the same outfit and day | `BAD_USER_INPUT` | This outfit is already logged for that day |
| `logWear(..., wornOn: "<today + 2 days>")` | `BAD_USER_INPUT` | The wear date cannot be in the future |
| `logWear(..., wornOn: "2026-02-30")` | `BAD_USER_INPUT` | Invalid input, `extensions.errors: [{ field: "wornOn", message: "Not a real date" }]` |
| `wearHistory(limit: 0)` | `BAD_USER_INPUT` | Invalid input, `extensions.errors: [{ field: "limit", ... }]` |
| `outfit(id: "abc")` | `GRAPHQL_VALIDATION_FAILED` | Int cannot represent non-integer value |
| The deep query below | `GRAPHQL_VALIDATION_FAILED` | Query is too deep: 7 levels, the maximum is 6 |

Example response:
```json
{
  "errors": [
    {
      "message": "Invalid input",
      "path": ["logWear"],
      "extensions": {
        "code": "BAD_USER_INPUT",
        "errors": [{ "field": "wornOn", "message": "Not a real date" }]
      }
    }
  ],
  "data": null
}
```

### Depth limit (rejected before anything runs)
```graphql
query TooDeep {
  outfits {            # 1
    wears {            # 2
      outfit {         # 3
        wears {        # 4
          outfit {     # 5
            wears {    # 6
              id       # 7  <- one level too deep
            }
          }
        }
      }
    }
  }
}
```
Remove the innermost `wears { id }` (and select `name` instead) to get a valid depth-6 query.

---

## N+1 demo

This query needs the outfits plus every outfit's items and wears. Thanks to the DataLoaders it costs
**4 SQL statements whatever the number of outfits**. Without them, 5 outfits would already need 16.
```graphql
query NoNPlusOne {
  outfits {
    name
    items { name }
    wears { wornOn }
  }
}
```

---

## Same requests with curl

```bash
TOKEN="eyJhbGciOi..."

curl -s -X POST http://localhost:4000/graphql \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"query":"query { wardrobeStats { totalItems totalOutfits totalWears } }"}'

curl -s -X POST http://localhost:4000/graphql \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"query":"mutation($outfitId: Int!) { logWear(outfitId: $outfitId) { id wornOn } }","variables":{"outfitId":3}}'
```
