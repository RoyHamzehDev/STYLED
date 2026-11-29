# Database step walkthrough

Business logic moved into PostgreSQL: CHECK constraints, triggers, views, a stored function and indexes, plus the backend code that uses them.

The changes are in this order: `schema.prisma`, the migration (section by section), `outfits.service.ts`, then the exception filter. After each code block: **What & why**, then **Example**, and **Differs from typical** where it applies.

---

## Part 1: `server/prisma/schema.prisma`

### 1.1 New columns on `ClothingItem`

```prisma
  // Wear tracking: maintained by a database trigger on OutfitWear, never written by the API
  wearCount  Int       @default(0)
  lastWornAt DateTime?
  // @default(now()) fills existing rows and inserts from the old Express client;
  // a BEFORE UPDATE trigger sets it on every update (even raw SQL)
  updatedAt  DateTime  @default(now()) @updatedAt
```

**What & why**
- `wearCount` is how many days the item has been worn. `lastWornAt` is the last date it was worn, or `null` if never.
- Both are values worked out from the `OutfitWear` table. They're stored on the item so a query like "my least worn items" is a plain column read with no joins.
- `updatedAt` records the last time the row changed.
- Every new column must work for the 13 items that already existed, and for the old Express app, which doesn't know these columns exist. So each one has a default (`0`, `now()`) or is nullable (`lastWornAt`).

**Example:** when the migration ran, each of the 13 existing items got `wearCount = 0`, `lastWornAt = null` and `updatedAt = <time of the migration>`. If the deployed Express app then creates an item, it doesn't send these fields, and Postgres fills in the defaults.

**Differs from typical:** a typical Prisma project uses only `@updatedAt`. That's handled in the Prisma Client (JavaScript), not by the database. So an update from the old Express app's older client, or from raw SQL, could leave it stale. I added `@default(now())` for existing rows, plus a database trigger (section 2.6) so it's always correct.

### 1.2 New column on `Outfit`

```prisma
  updatedAt  DateTime @default(now()) @updatedAt // same approach as ClothingItem.updatedAt
```

**What & why:** same idea as above, for outfits.

**Example:** a user renames "Work Monday" to "Work Tuesday", and `updatedAt` jumps to now.

### 1.3 New model `OutfitWear` and its relations

```prisma
// One row = "this outfit was worn on this day". Inserting or deleting a row makes a trigger
// recalculate wearCount and lastWornAt on the outfit's clothing items.
model OutfitWear {
  id        Int      @id @default(autoincrement())
  wornOn    DateTime @default(dbgenerated("CURRENT_DATE")) @db.Date // date only, defaults to today
  note      String?
  createdAt DateTime @default(now())

  outfitId Int
  userId   Int
  outfit   Outfit @relation(fields: [outfitId], references: [id], onDelete: Cascade)
  user     User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([outfitId, wornOn]) // an outfit can be logged at most once per day
  @@index([userId])
}
```
The back-references added to the other models:
```prisma
// in User
  outfitWears   OutfitWear[]
// in Outfit
  wears         OutfitWear[]
```

**What & why**
- This is a log table: each row means "I wore this outfit on this date".
- `@db.Date` stores only the date, with no time, because "worn on Monday" is what matters.
- `dbgenerated("CURRENT_DATE")` makes the database fill in today when no date is given.
- `onDelete: Cascade` means deleting the outfit or the user also deletes its wear history.
- `@@unique([outfitId, wornOn])` stops the same outfit being logged twice on one day.

**Example:** a user taps "I wore this today" on outfit 26. That inserts `{ outfitId: 26, userId: 31 }` and the database sets `wornOn = 2026-11-29`. If they tap again the same day, Postgres rejects it with a duplicate error (`23505`).

**Differs from typical:** many apps would store `wornOn` as a full timestamp. A date-only column makes "once per day" a simple unique constraint.

### 1.4 New indexes in the schema

```prisma
  // in ClothingItem
  @@index([userId])
  @@index([userId, category]) // "my tops", "my bottoms" (filters, Surprise Me)
  // GIN indexes make "array contains" filters (styles has X, seasons has Y) fast
  @@index([styles], type: Gin)
  @@index([colors], type: Gin)
  @@index([seasons], type: Gin)

  // in Outfit
  @@index([userId])
```
These are explained with the migration in section 2.13. I declared them in `schema.prisma` and not only in SQL so Prisma knows about them and doesn't report them as "drift".

### 1.5 `Feedback @@unique([userId, outfitId])`

No change was needed: it was already in the schema and the init migration. It means one rating per user per outfit.

---

## Part 2: the migration
File: `server/prisma/migrations/20261128174703_db_business_logic/migration.sql`

I created it with `prisma migrate dev --create-only`. That writes the SQL file without applying it, so I could append my own SQL before it ran. Prisma generated the first part (sections 2.1, 2.2 and 2.13). I wrote everything from section 2.3 onwards.

### 2.1 Generated: new columns

```sql
ALTER TABLE "ClothingItem" ADD COLUMN     "lastWornAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "wearCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Outfit" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
```
**What & why:** this is the SQL form of section 1.1. Adding a `NOT NULL` column only works on a table that already has rows if there's a `DEFAULT`, so the defaults are required here.

### 2.2 Generated: the `OutfitWear` table

```sql
CREATE TABLE "OutfitWear" (
    "id" SERIAL NOT NULL,
    "wornOn" DATE NOT NULL DEFAULT CURRENT_DATE,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outfitId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    CONSTRAINT "OutfitWear_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OutfitWear_outfitId_wornOn_key" ON "OutfitWear"("outfitId", "wornOn");
ALTER TABLE "OutfitWear" ADD CONSTRAINT "OutfitWear_outfitId_fkey" FOREIGN KEY ("outfitId") REFERENCES "Outfit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OutfitWear" ADD CONSTRAINT "OutfitWear_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```
**What & why:** this is the SQL form of section 1.3. The foreign keys guarantee that a wear always points to a real outfit and a real user.

### 2.3 Header comment and the custom error codes

```sql
-- Custom errors use SQLSTATE class "ST" (Styled) and a "STYLED_..." message prefix so the
-- API's exception filter can recognise them and answer 400 instead of 500.
--   ST001 item does not belong to the outfit's owner
--   ST002 outfit would have more than 10 items
--   ST003 wear logged by someone who does not own the outfit
```
**What & why**
- Every Postgres error has a 5-character SQLSTATE code. For example, `23514` means a CHECK failed and `23505` means a duplicate value.
- I gave our own trigger errors their own codes, `ST001` to `ST003`. That way the API can tell "a user broke a business rule" (that's a 400) apart from "the server crashed" (that's a 500).

**Differs from typical:** most tutorials use `RAISE EXCEPTION 'some text'`, which always gets the generic code `P0001`. The API would then have to match on the error text, which breaks if someone rewords the message. Custom codes are a stable thing for the API to check.

---

### 2.4 CHECK constraints

```sql
-- "~ '\S'" = contains at least one non-whitespace character (so "   " is rejected)
ALTER TABLE "ClothingItem" ADD CONSTRAINT "ClothingItem_name_not_blank" CHECK ("name" ~ '\S');
ALTER TABLE "ClothingItem" ADD CONSTRAINT "ClothingItem_colors_not_empty"
  CHECK ("colors" IS NOT NULL AND cardinality("colors") >= 1);
ALTER TABLE "Outfit" ADD CONSTRAINT "Outfit_name_not_blank" CHECK ("name" ~ '\S');
-- CURRENT_DATE is evaluated when the row is written, so past rows never become invalid
ALTER TABLE "OutfitWear" ADD CONSTRAINT "OutfitWear_wornOn_not_future" CHECK ("wornOn" <= CURRENT_DATE);
```

**`ClothingItem_name_not_blank`**
- **What & why:** an item name must contain at least one character that isn't a space, tab or similar. `~` is Postgres's regex match, and `\S` means "a non-whitespace character". Zod already checks this in the API, but the database rule also protects against any other client: the old app, a script, or a manual SQL edit.
- **Example:** `INSERT ... name = '   '` fails with `violates check constraint "ClothingItem_name_not_blank"`, and the API returns `400 {"message":"Name is required"}`.
- **Differs from typical:** the usual version is `CHECK (name <> '')`, but that still lets `"   "` through. `btrim(name) <> ''` only trims spaces, not tabs. The regex rejects every kind of whitespace, just like Zod's `.trim()`.

**`ClothingItem_colors_not_empty`**
- **What & why:** every item needs at least one colour. `cardinality()` is the number of elements in an array. I added `IS NOT NULL` because the column allows `NULL`, and a CHECK that evaluates to `NULL` *passes*.
- **Example:** creating an item with `colors = '{}'` is rejected, and the API returns `400 {"message":"Pick at least one color"}`.

**`Outfit_name_not_blank`**
- Same rule as for item names, applied to outfits.
- **Example:** renaming an outfit to `"\t "` is rejected.

**`OutfitWear_wornOn_not_future`**
- **What & why:** you can't log that you wore something tomorrow.
- **Example:** logging a wear for 2026-12-02 when today is 2026-11-29 fails, and the API returns `400 {"message":"The wear date cannot be in the future"}`.
- **Differs from typical:** Postgres docs advise that CHECK conditions shouldn't depend on the current time, because the value changes. It's safe here because the rule only gets *looser* over time: a past date never becomes a future date. The catch is that `CURRENT_DATE` is in UTC, so users ahead of UTC (Lebanon is UTC+2) would be rejected for "today" between midnight and 2 a.m. local time.
- **Update (GraphQL step):** migration `20261129162624_wear_date_timezone_tolerance` replaced this CHECK with `"wornOn" <= CURRENT_DATE + 1` under the same name, to fix that time-zone issue.

---

### 2.5 How triggers work

Every trigger below has two parts:
1. A **trigger function** (`CREATE FUNCTION ... RETURNS trigger`). This is the code. It can read `NEW` (the row being written) and `OLD` (the row as it was before).
2. A **trigger** (`CREATE TRIGGER ... ON table ... EXECUTE FUNCTION ...`). This tells Postgres *when* to run that code.

There are two timings:
- **BEFORE** runs before the row is saved. It can change `NEW` or cancel the change with `RAISE EXCEPTION`.
- **AFTER** runs once the row is saved. It's used to react, for example by updating other tables.

`FOR EACH ROW` runs the function once per affected row.

---

### 2.6 Trigger: `updatedAt`

```sql
CREATE FUNCTION styled_set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."updatedAt" := now() AT TIME ZONE 'UTC';
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ClothingItem_set_updated_at" BEFORE UPDATE ON "ClothingItem"
  FOR EACH ROW EXECUTE FUNCTION styled_set_updated_at();
CREATE TRIGGER "Outfit_set_updated_at" BEFORE UPDATE ON "Outfit"
  FOR EACH ROW EXECUTE FUNCTION styled_set_updated_at();
```

**What & why**
- Just before any row in `ClothingItem` or `Outfit` is updated, this overwrites `updatedAt` with the current time. `RETURN NEW` tells Postgres to save the modified row.
- One function is shared by two triggers.
- `AT TIME ZONE 'UTC'`: Prisma stores timestamps as UTC in columns with no time zone. Plain `now()` would be converted using the connection's time zone, which could be wrong.

**Example:** a user edits "Blue Tee" and changes its season. Whether the request comes from the NestJS app, the old Express app or the Neon SQL editor, `updatedAt` becomes the current UTC time. In my test, `updatedAt > createdAt` became true right after a raw SQL `UPDATE`.

**Differs from typical:** see section 1.1. Prisma's `@updatedAt` only works from Prisma Client, and the trigger works from anywhere.

---

### 2.7 Trigger: an outfit can only contain its owner's items (`ST001`)

```sql
CREATE FUNCTION styled_check_outfit_item_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  outfit_owner integer;
  item_owner   integer;
BEGIN
  SELECT "userId" INTO outfit_owner FROM "Outfit" WHERE id = NEW."outfitId";
  SELECT "userId" INTO item_owner FROM "ClothingItem" WHERE id = NEW."clothingItemId";
  -- A missing outfit/item is left to the foreign keys; here we only compare owners
  IF outfit_owner IS DISTINCT FROM item_owner AND outfit_owner IS NOT NULL AND item_owner IS NOT NULL THEN
    RAISE EXCEPTION 'STYLED_ITEM_NOT_OWNED: item % does not belong to the owner of outfit %',
      NEW."clothingItemId", NEW."outfitId"
      USING ERRCODE = 'ST001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "OutfitClothingItem_check_owner" BEFORE INSERT OR UPDATE ON "OutfitClothingItem"
  FOR EACH ROW EXECUTE FUNCTION styled_check_outfit_item_owner();
```

**What & why**
- Before a row is added to the join table, this looks up who owns the outfit and who owns the item. If they're different people, it cancels the insert with code `ST001`. The `%` placeholders are filled with the ids, which helps when reading logs.
- This is a **security** rule. Without it, a bug in the API could let user A put user B's item into an outfit, and then see B's private photo.
- The service already checks this (`assertOwnsItems`). The trigger is a second layer of protection that no client can get around.

**Example:** user 31 sends `POST /api/outfits { itemIds: [10, 77] }`, where item 77 belongs to user 32. The service normally rejects it first with `400 "One or more items were not found"`. If that check were missing or buggy, the trigger would block the insert and the filter would return the same 400. My raw SQL test returned `[ST001] STYLED_ITEM_NOT_OWNED: item 77 does not belong to the owner of outfit 26`.

**Differs from typical**
- Most apps check ownership only in the backend code. Putting it in the database means the rule holds whichever client writes the data.
- If the outfit or item doesn't exist, I let the foreign key report it rather than writing a second error for the same problem.

---

### 2.8 Trigger: at most 10 items per outfit (`ST002`)

```sql
CREATE FUNCTION styled_check_outfit_item_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  current_count integer;
BEGIN
  -- Lock the outfit row so two simultaneous inserts cannot both see "9 items" and make 11
  PERFORM 1 FROM "Outfit" WHERE id = NEW."outfitId" FOR UPDATE;
  -- In a BEFORE ROW trigger, rows inserted earlier by the same statement (createMany) are visible
  SELECT count(*) INTO current_count FROM "OutfitClothingItem" WHERE "outfitId" = NEW."outfitId";
  IF current_count >= 10 THEN
    RAISE EXCEPTION 'STYLED_OUTFIT_TOO_MANY_ITEMS: outfit % already has 10 items', NEW."outfitId"
      USING ERRCODE = 'ST002';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "OutfitClothingItem_check_limit" BEFORE INSERT ON "OutfitClothingItem"
  FOR EACH ROW EXECUTE FUNCTION styled_check_outfit_item_limit();
```

**What & why**
- Before each new link row is saved, this counts how many items the outfit already has. If it's already 10, the insert is cancelled.
- A CHECK constraint can't do this, because a CHECK only sees one row and this rule depends on counting other rows. That's why it has to be a trigger.

**Example:** outfit "Big" has 10 items and the user adds an 11th. The insert is rejected, and the API returns `400 {"message":"An outfit can have at most 10 items"}`. If Prisma's `createMany` inserts 11 rows in one statement, row 11 fails, and the whole statement is undone: in my test the outfit had 0 links afterwards, not 10.

**Differs from typical:** two details that a basic version usually misses.
1. **`FOR UPDATE` lock.** Picture two browser tabs each adding an item to an outfit that has 9. Without the lock, both count 9 at the same moment, both pass, and the outfit ends up with 11. `FOR UPDATE` makes the second request wait until the first finishes, so it then counts 10 and is rejected.
2. **Multi-row inserts.** I relied on a documented Postgres behaviour: in a BEFORE ROW trigger, rows inserted earlier by the same statement are already visible. That's why counting works for `createMany`, which inserts all its rows in one statement.

---

### 2.9 Trigger: only the outfit's owner can log a wear (`ST003`)

```sql
CREATE FUNCTION styled_check_wear_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Outfit" WHERE id = NEW."outfitId" AND "userId" = NEW."userId") THEN
    -- If the outfit does not exist at all, let the foreign key report it
    IF EXISTS (SELECT 1 FROM "Outfit" WHERE id = NEW."outfitId") THEN
      RAISE EXCEPTION 'STYLED_WEAR_NOT_OWNER: user % does not own outfit %', NEW."userId", NEW."outfitId"
        USING ERRCODE = 'ST003';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "OutfitWear_check_owner" BEFORE INSERT OR UPDATE OF "outfitId", "userId" ON "OutfitWear"
  FOR EACH ROW EXECUTE FUNCTION styled_check_wear_owner();
```

**What & why**
- `OutfitWear` stores both `outfitId` and `userId` (the `userId` makes per-user stats fast). That means the two could disagree.
- This trigger guarantees they agree: the user logging the wear must own the outfit.

**Example:** user 32 tries to log a wear of outfit 26, which belongs to user 31. It's rejected, and the API returns `400 {"message":"You can only log wears for your own outfits"}`. This matters once the GraphQL "log wear" mutation exists.

**Differs from typical:** the spec asked for "before insert". I also run it on `UPDATE OF "outfitId", "userId"`, so nobody can insert a valid wear and then edit it to point at someone else's outfit. `UPDATE OF` columns means it only fires when those particular columns are changed.

---

### 2.10 Wear counting: recalculation function and two triggers

**Shared function:**
```sql
CREATE FUNCTION styled_recalc_item_wears(p_item_ids integer[]) RETURNS void LANGUAGE sql AS $$
  UPDATE "ClothingItem" c
  SET "wearCount" = s.wear_count, "lastWornAt" = s.last_worn
  FROM (
    SELECT i.id,
           count(DISTINCT w."wornOn")::integer AS wear_count,
           max(w."wornOn")::timestamp(3)       AS last_worn
    FROM unnest(p_item_ids) AS i(id)
    LEFT JOIN "OutfitClothingItem" l ON l."clothingItemId" = i.id
    LEFT JOIN "OutfitWear" w ON w."outfitId" = l."outfitId"
    GROUP BY i.id
  ) s
  WHERE c.id = s.id
    -- skip rows whose values did not change (no pointless writes)
    AND (c."wearCount" IS DISTINCT FROM s.wear_count OR c."lastWornAt" IS DISTINCT FROM s.last_worn);
$$;
```

**What & why**
- You give it a list of item ids. For each item it finds every outfit the item is in, then every wear of those outfits.
- It sets `wearCount` to the number of distinct days worn, and `lastWornAt` to the latest of those days.
- `unnest` turns the id array into rows. `LEFT JOIN` keeps items with no wears, so their count becomes 0 and the date becomes null.
- The last `WHERE` skips rows that wouldn't change, to avoid unnecessary writes.

**Trigger A: a wear is logged, edited or deleted:**
```sql
CREATE FUNCTION styled_on_outfit_wear_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  outfit_ids integer[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    outfit_ids := ARRAY[NEW."outfitId"];
  ELSIF TG_OP = 'DELETE' THEN
    outfit_ids := ARRAY[OLD."outfitId"];
  ELSE
    outfit_ids := ARRAY[OLD."outfitId", NEW."outfitId"];
  END IF;

  PERFORM styled_recalc_item_wears(ARRAY(
    SELECT "clothingItemId" FROM "OutfitClothingItem" WHERE "outfitId" = ANY(outfit_ids)
  ));
  RETURN NULL; -- return value of an AFTER trigger is ignored
END;
$$;

CREATE TRIGGER "OutfitWear_recalc_items" AFTER INSERT OR DELETE OR UPDATE OF "outfitId", "wornOn" ON "OutfitWear"
  FOR EACH ROW EXECUTE FUNCTION styled_on_outfit_wear_change();
```
- `TG_OP` tells the function which operation fired it. On an insert only `NEW` exists, on a delete only `OLD`, and on an update both, because an edit can move a wear from one outfit to another.
- It's an **AFTER** trigger because it should only update the counts once the wear is actually saved.

**Trigger B: an item is added to or removed from an outfit:**
```sql
CREATE FUNCTION styled_on_outfit_item_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM styled_recalc_item_wears(ARRAY[OLD."clothingItemId"]);
  ELSE
    PERFORM styled_recalc_item_wears(ARRAY[NEW."clothingItemId"]);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "OutfitClothingItem_recalc_wears" AFTER INSERT OR DELETE ON "OutfitClothingItem"
  FOR EACH ROW EXECUTE FUNCTION styled_on_outfit_item_change();
```

**Example (actual test).** Outfit "Look" holds T1 (top) and B1 (bottom).
1. Log a wear for 2 days ago: T1 and B1 become count 1, last worn 2 days ago.
2. Log a wear for today: both become count 2, last worn today.
3. Log today again: rejected by the unique constraint.
4. Add boots F1 to "Look": F1 becomes count 2, last worn today (Trigger B).
5. Delete today's wear: all three become count 1, last worn 2 days ago.
6. Delete the outfit: all three go back to count 0, `lastWornAt = null`.

**Differs from typical: three choices.**
1. **Recalculate, don't add 1.** The usual approach is `wearCount = wearCount + 1` on insert and `- 1` on delete. That's faster, but if anything is ever missed (a failed request, a manual SQL fix, a bug), the counter stays wrong forever. Recalculating from the tables means the value always matches the data and fixes itself.
2. **Trigger B wasn't in the spec, but it's needed.** When an outfit is deleted, Postgres's cascade removes its item links *before* its wears. By the time Trigger A runs for those wears, it asks "which items are in this outfit?" and gets nothing back, so the counts would stay wrong. Trigger B recalculates each item as its link is removed, so the counts end up correct. Step 6 above proves it.
3. **Distinct days, not wear rows.** If the same jacket is in two outfits and both are logged on the same day, that counts as 1 day, not 2.

**Side effect to mention:** recalculating updates the item row, which fires the `updatedAt` trigger. So logging a wear also changes the item's `updatedAt`.

---

### 2.11 Views

**`WardrobeStats`:**
```sql
CREATE VIEW "WardrobeStats" AS
SELECT
  u.id                       AS "userId",
  coalesce(i.total, 0)       AS "totalItems",
  coalesce(i.tops, 0)        AS "tops",
  coalesce(i.bottoms, 0)     AS "bottoms",
  coalesce(i.dresses, 0)     AS "dresses",
  coalesce(i.outerwear, 0)   AS "outerwear",
  coalesce(i.footwear, 0)    AS "footwear",
  coalesce(i.accessories, 0) AS "accessories",
  coalesce(i.other, 0)       AS "other",
  coalesce(o.total, 0)       AS "totalOutfits",
  coalesce(o.favorites, 0)   AS "favoriteOutfits",
  coalesce(w.total, 0)       AS "totalWears"
FROM "User" u
LEFT JOIN (
  SELECT "userId",
         count(*)::integer                                          AS total,
         (count(*) FILTER (WHERE category = 'TOP'))::integer         AS tops,
         (count(*) FILTER (WHERE category = 'BOTTOM'))::integer      AS bottoms,
         (count(*) FILTER (WHERE category = 'DRESS'))::integer       AS dresses,
         (count(*) FILTER (WHERE category = 'OUTERWEAR'))::integer   AS outerwear,
         (count(*) FILTER (WHERE category = 'FOOTWEAR'))::integer    AS footwear,
         (count(*) FILTER (WHERE category = 'ACCESSORIES'))::integer AS accessories,
         (count(*) FILTER (WHERE category = 'OTHER'))::integer       AS other
  FROM "ClothingItem" GROUP BY "userId"
) i ON i."userId" = u.id
LEFT JOIN (
  SELECT "userId", count(*)::integer AS total, (count(*) FILTER (WHERE "isFavorite"))::integer AS favorites
  FROM "Outfit" GROUP BY "userId"
) o ON o."userId" = u.id
LEFT JOIN (
  SELECT "userId", count(*)::integer AS total FROM "OutfitWear" GROUP BY "userId"
) w ON w."userId" = u.id;
```

**What & why**
- One row per user with their dashboard numbers. A view is a saved query: it stores no data and is recalculated every time it's read, so it's never out of date.
- `count(*) FILTER (WHERE ...)` counts only the rows matching the condition, which gives one column per category from a single pass over the table.
- Each table is grouped separately and then joined to `User` with `LEFT JOIN`, so users with nothing still get a row, and `coalesce` turns the missing values into 0.

**Example:** the GraphQL `wardrobeStats` query runs `SELECT * FROM "WardrobeStats" WHERE "userId" = 31` and gets `{ totalItems: 14, tops: 1, bottoms: 1, outerwear: 1, footwear: 1, other: 10, totalOutfits: 2, favoriteOutfits: 1, totalWears: 1 }` (the numbers from the test).

**Differs from typical**
- **Grouping each table separately.** The obvious version joins items, outfits and wears together, then counts. That multiplies rows: 14 items × 2 outfits would report 28 items. Grouping each table on its own first avoids this.
- **Typed columns, not JSON.** I used one column per category instead of a JSON object. Typed columns map cleanly onto a GraphQL type. The cost is that a new category means updating the view.

**`UnwornItems`:**
```sql
CREATE VIEW "UnwornItems" AS
SELECT id, "userId", name, category, styles, colors, seasons, "imageUrl", "createdAt", "updatedAt"
FROM "ClothingItem"
WHERE "wearCount" = 0;
```

**What & why:** all items that have never been worn, which are good candidates to "wear more" or donate. It reads the stored `wearCount`, which is exactly why that column is kept on the item.

**Example:** `SELECT * FROM "UnwornItems" WHERE "userId" = 31` returned O1 and X1 to X10 (11 items) in the test.

**Differs from typical:** I listed the columns instead of using `SELECT *`. In Postgres, a view's `*` is fixed to the columns that existed when the view was created, so listing them makes that explicit.

---

### 2.12 The `surprise_outfit` function

```sql
-- A random item of one category for one user, optionally only items tagged with a season
CREATE FUNCTION styled_random_item(p_user_id integer, p_category "Category", p_season text)
RETURNS integer LANGUAGE sql VOLATILE AS $$
  SELECT id FROM "ClothingItem"
  WHERE "userId" = p_user_id
    AND category = p_category
    AND (p_season IS NULL OR p_season::"Season" = ANY(seasons))
  ORDER BY random()
  LIMIT 1;
$$;

CREATE FUNCTION surprise_outfit(p_user_id integer, p_season text DEFAULT NULL)
RETURNS integer[] LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  v_top    integer := styled_random_item(p_user_id, 'TOP', p_season);
  v_bottom integer := styled_random_item(p_user_id, 'BOTTOM', p_season);
BEGIN
  IF v_top IS NULL OR v_bottom IS NULL THEN
    RETURN ARRAY[]::integer[];
  END IF;

  RETURN array_remove(ARRAY[
    styled_random_item(p_user_id, 'OUTERWEAR', p_season),
    v_top,
    v_bottom,
    styled_random_item(p_user_id, 'FOOTWEAR', p_season)
  ], NULL);
END;
$$;
```

**What & why**
- `styled_random_item` picks one random item of a given category for a user.
  - `ORDER BY random() LIMIT 1` shuffles and takes the first.
  - `p_season IS NULL OR ...` means "no season filter, or the item is tagged with that season".
  - `= ANY(seasons)` checks whether the value is in the array.
- `surprise_outfit` builds the outfit:
  - It picks a top and a bottom. If either is missing, it returns an empty array.
  - Otherwise it builds `[outerwear, top, bottom, footwear]`.
  - `array_remove(..., NULL)` drops the optional slots that found nothing.
- These are the same rules as the old JavaScript code, now running in the database.
- `VOLATILE` tells Postgres the result can differ between calls even with the same inputs (it's random), so Postgres never reuses a previous result.

**Example:** a user with one summer top, one summer and winter bottom, a winter coat and winter boots:
- `surprise_outfit(31)` returns `{coat, top, bottom, boots}`.
- `surprise_outfit(31, 'SUMMER')` returns `{top, bottom}`, because the coat and boots aren't summer items.
- `surprise_outfit(31, 'WINTER')` returns `{}`, because there's no winter top. The API then returns 400 "Add at least one top and one bottom to use Surprise Me".

**Differs from typical**
- **Ids, not rows.** The function returns item ids rather than full rows. The API then loads the rows with Prisma, which keeps the JSON exactly as before (dates, enum values and so on).
- **One helper for four picks.** A single helper function is easier to explain than four copies of the same query.
- **Performance note.** `ORDER BY random()` is fine for a wardrobe of tens of items; very large tables would need another method.

---

### 2.13 Indexes (generated by Prisma from section 1.4)

```sql
CREATE INDEX "OutfitWear_userId_idx" ON "OutfitWear"("userId");
CREATE INDEX "ClothingItem_userId_idx" ON "ClothingItem"("userId");
CREATE INDEX "ClothingItem_userId_category_idx" ON "ClothingItem"("userId", "category");
CREATE INDEX "ClothingItem_styles_idx" ON "ClothingItem" USING GIN ("styles");
CREATE INDEX "ClothingItem_colors_idx" ON "ClothingItem" USING GIN ("colors");
CREATE INDEX "ClothingItem_seasons_idx" ON "ClothingItem" USING GIN ("seasons");
CREATE INDEX "Outfit_userId_idx" ON "Outfit"("userId");
```

**What & why**
- An index is like a book's index: Postgres can jump straight to matching rows instead of reading the whole table.
- **`userId` indexes.** Almost every query filters by the logged-in user ("my items", "my outfits", "my wears"). Postgres does *not* automatically index foreign key columns, so we have to add these ourselves.
- **`(userId, category)`.** A two-column index for "user 31's tops", which is used by the category filter and by `styled_random_item`.
- **GIN indexes.** A normal (B-tree) index can't answer "does this array *contain* WINTER?". A GIN (Generalized Inverted Index) stores each array element separately, like a list of "WINTER → items 3, 8, 12", so contains-queries are fast.

**Example:** `GET /api/items?season=WINTER&color=BLACK` becomes `WHERE "userId" = 31 AND seasons @> '{WINTER}' AND colors @> '{BLACK}'` (`@>` means "contains"), and the indexes can serve it. Honestly, with 13 items Postgres will still just read the whole table because that's faster. The indexes matter as the data grows, and they show the design is thought through.

**Differs from typical:** `(userId, category)` also serves queries on `userId` alone, because it starts with `userId`. So the plain `userId` index on ClothingItem is technically redundant. It was kept because the spec asked for it explicitly, but it could be dropped.

---

## Part 3: `server/src/outfits/outfits.service.ts`

```ts
  /**
   * Random unsaved outfit suggestion. The picking happens in the database: the stored function
   * surprise_outfit() returns the chosen ids in display order [outerwear?, top, bottom, footwear?],
   * or an empty array when the user has no top or no bottom (for that season).
   *
   * @param userId - the logged-in user
   * @param query - optional `season` filter (already validated by SurpriseQuerySchema)
   * @returns the suggested clothing items, in display order
   * @throws BadRequestException when the user lacks a top or a bottom
   */
  async surprise(userId: number, { season }: SurpriseQueryDto) {
    // Tagged template: userId and season are sent as query parameters, never pasted into the SQL
    const [row] = await this.prisma.$queryRaw<{ ids: number[] }[]>`
      SELECT surprise_outfit(${userId}::integer, ${season ?? null}::text) AS ids
    `;
    const ids = row?.ids ?? [];

    if (ids.length === 0) {
      throw new BadRequestException("Add at least one top and one bottom to use Surprise Me");
    }

    // findMany does not keep the order of `in`, so put the items back in the function's order
    const items = await this.prisma.clothingItem.findMany({ where: { id: { in: ids }, userId } });
    return ids.flatMap((id) => items.find((item) => item.id === id) ?? []);
  }
```
I also removed the now-unused `Category` import.

**What & why**
- **Before:** the service loaded *all* the user's items into Node and picked randomly in JavaScript.
- **Now:** the database does the picking and returns only up to 4 ids, then Prisma loads just those items.
- **`$queryRaw` with backticks (a tagged template).** Prisma turns each `${...}` into a query parameter (`$1`, `$2`), so a value like `season` can never be run as SQL. That protects against SQL injection.
- **`::integer` / `::text`.** These casts tell Postgres the parameter types, so it can find the function even when `season` is `null`.
- **Re-ordering.** `findMany` returns rows in whatever order the database likes, so `ids.flatMap(...)` puts them back into display order.
- **`userId` in the `where`.** This is a second ownership check, in case anything ever went wrong upstream.

**Example:**
1. `GET /api/outfits/surprise?season=WINTER` runs `SELECT surprise_outfit(31, 'WINTER')`, which returns `{12, 9, 4, 15}`.
2. Prisma loads those 4 items, and the API returns `{ items: [coat, sweater, jeans, boots] }`.
3. If the function returns `{}`, the API returns `400 "Add at least one top and one bottom to use Surprise Me"`, the same as before.

**Differs from typical:** a typical NestJS app keeps this logic in the service. The *choosing* moved into Postgres (the project requirement), but the HTTP concern stays in the service: deciding that an empty result means 400, and what message to send.

---

## Part 4: the exception filter

### 4.1 New file `server/src/common/filters/database-errors.ts`

```ts
import { Prisma } from "../../../generated/prisma/client.js";

// Errors raised by our own triggers (RAISE EXCEPTION ... USING ERRCODE = 'ST00x'),
// see prisma/migrations/20261128174703_db_business_logic/migration.sql
const TRIGGER_MESSAGES: Record<string, string> = {
  ST001: "One or more items were not found", // item belongs to another user
  ST002: "An outfit can have at most 10 items",
  ST003: "You can only log wears for your own outfits",
};

// CHECK constraint violations (SQLSTATE 23514), keyed by constraint name
const CHECK_MESSAGES: Record<string, string> = {
  ClothingItem_name_not_blank: "Name is required",
  ClothingItem_colors_not_empty: "Pick at least one color",
  Outfit_name_not_blank: "Name is required",
  OutfitWear_wornOn_not_future: "The wear date cannot be in the future",
};

const CHECK_VIOLATION = "23514";

/**
 * Turns a database business-rule error into a message that is safe to show to the user.
 * ...
 * @param exception - anything thrown while handling a request
 * @returns the friendly message for a trigger or CHECK error, or `null` for any other error
 */
export function getDatabaseRuleMessage(exception: unknown): string | null {
  if (!(exception instanceof Prisma.PrismaClientKnownRequestError)) return null;

  const cause = (exception.meta?.driverAdapterError as { cause?: { originalCode?: unknown; originalMessage?: unknown } } | undefined)?.cause;
  const code = typeof cause?.originalCode === "string" ? cause.originalCode : undefined;
  if (!code) return null;

  const triggerMessage = TRIGGER_MESSAGES[code];
  if (triggerMessage) return triggerMessage;

  if (code === CHECK_VIOLATION) {
    // PostgreSQL's message: new row for relation "X" violates check constraint "Name"
    const message = typeof cause?.originalMessage === "string" ? cause.originalMessage : "";
    const constraint = /check constraint "([^"]+)"/.exec(message)?.[1];
    return (constraint && CHECK_MESSAGES[constraint]) || "Invalid data";
  }

  return null;
}
```
(The GraphQL step later added a duplicate-wear mapping at the top of this function; see the GraphQL walkthrough.)

**What & why**
- When a trigger or CHECK fails, Prisma throws an error. This function digs out the original Postgres code and converts it into a user-friendly sentence.
- It returns `null` for anything that isn't one of our business rules, so real bugs still become 500s.
- **Where the code lives.** With the `pg` driver adapter, Prisma 7 wraps every such error as code `P2039` ("database error"). The real SQLSTATE is in `meta.driverAdapterError.cause.originalCode`. I found that by causing real errors and printing them, not by guessing.
- **CHECK errors.** Postgres puts the constraint name only inside the message text, for example `violates check constraint "ClothingItem_name_not_blank"`. So a small regex pulls it out. That's also why the constraints have clear, deliberate names.
- **Same message as the service.** `ST001` reuses the service's existing message, so a user gets the same response whether the service or the trigger catches the problem. It also doesn't reveal that the item exists and belongs to someone else.

### 4.2 Change in `all-exceptions.filter.ts`

```ts
import { getDatabaseRuleMessage } from "./database-errors.js";
...
    // A business rule enforced by the database (trigger or CHECK constraint) was broken:
    // that is the client's fault, so 400 with a friendly message instead of a 500
    const ruleMessage = getDatabaseRuleMessage(exception);
    if (ruleMessage) {
      res.status(400).json({ message: ruleMessage });
      return;
    }

    // Anything else is a bug or a crash: log it, but never leak details to the client
```

**What & why**
- The global filter already turns Nest's `HttpException`s into JSON. Before falling through to the generic 500, it now asks "is this a broken database rule?" and, if so, returns `400 { message }`, the same shape as every other 400 `{message}` in the API.
- It lives in the global filter, so every current and future service (including the GraphQL resolvers) gets this for free, with no try/catch in each method.

**Example (verified):** real database errors sent through the compiled filter:

| Database error | API response |
|---|---|
| ST001 (another user's item) | `400 {"message":"One or more items were not found"}` |
| ST002 (11 items) | `400 {"message":"An outfit can have at most 10 items"}` |
| ST003 (not your outfit) | `400 {"message":"You can only log wears for your own outfits"}` |
| Blank item name | `400 {"message":"Name is required"}` |
| No colours | `400 {"message":"Pick at least one color"}` |
| Future wear date | `400 {"message":"The wear date cannot be in the future"}` |
| `SELECT 1/0` (a real bug) | `500 {"message":"Something went wrong"}` |

**Differs from typical:** the common NestJS pattern is a try/catch in each service, or a Prisma-specific filter that maps `P2002` and similar codes. Mapping on the *Postgres* code instead ties the API to the rules defined in the migration. The only rule duplicated in code is the message text.

---

## Summary: where this differs from a typical approach

| Typical approach | What I did | Why |
|---|---|---|
| Rules only in the NestJS services | Same rules also in the database (CHECKs and triggers) | Protects the data from any client: the old Express app, scripts, manual SQL |
| `RAISE EXCEPTION 'text'` (code P0001) | Custom SQLSTATE `ST001` to `ST003` | The API can recognise errors without matching on text |
| `wearCount + 1` / `- 1` | Full recalculation | Always matches the data, never drifts |
| Only the requested OutfitWear trigger | Extra trigger on OutfitClothingItem | Deleting an outfit would otherwise leave counts wrong |
| Count limit without a lock | `FOR UPDATE` lock | Two simultaneous requests can't make 11 items |
| `CHECK (name <> '')` | `CHECK (name ~ '\S')` | Also rejects names that are only spaces or tabs |
| One big join in the stats view | Group each table, then join | Avoids double counting |
| Prisma `@updatedAt` only | Default plus database trigger | Correct for every client and for existing rows |
| Map Prisma codes like P2002 | Map the Postgres code from the driver adapter error | Prisma 7 + pg adapter reports all of these as P2039 |
