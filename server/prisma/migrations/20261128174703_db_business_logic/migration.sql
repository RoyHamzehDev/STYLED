-- AlterTable
ALTER TABLE "ClothingItem" ADD COLUMN     "lastWornAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "wearCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Outfit" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "OutfitWear" (
    "id" SERIAL NOT NULL,
    "wornOn" DATE NOT NULL DEFAULT CURRENT_DATE,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outfitId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "OutfitWear_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutfitWear_userId_idx" ON "OutfitWear"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "OutfitWear_outfitId_wornOn_key" ON "OutfitWear"("outfitId", "wornOn");

-- CreateIndex
CREATE INDEX "ClothingItem_userId_idx" ON "ClothingItem"("userId");

-- CreateIndex
CREATE INDEX "ClothingItem_userId_category_idx" ON "ClothingItem"("userId", "category");

-- CreateIndex
CREATE INDEX "ClothingItem_styles_idx" ON "ClothingItem" USING GIN ("styles");

-- CreateIndex
CREATE INDEX "ClothingItem_colors_idx" ON "ClothingItem" USING GIN ("colors");

-- CreateIndex
CREATE INDEX "ClothingItem_seasons_idx" ON "ClothingItem" USING GIN ("seasons");

-- CreateIndex
CREATE INDEX "Outfit_userId_idx" ON "Outfit"("userId");

-- AddForeignKey
ALTER TABLE "OutfitWear" ADD CONSTRAINT "OutfitWear_outfitId_fkey" FOREIGN KEY ("outfitId") REFERENCES "Outfit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutfitWear" ADD CONSTRAINT "OutfitWear_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================================
-- Hand-written business logic (Prisma does not generate CHECKs, functions, triggers or views).
-- Everything below is additive: no existing table/column is renamed or dropped, and the
-- existing data was checked against every constraint before this migration was applied.
-- Custom errors use SQLSTATE class "ST" (Styled) and a "STYLED_..." message prefix so the
-- API's exception filter can recognise them and answer 400 instead of 500.
--   ST001 item does not belong to the outfit's owner
--   ST002 outfit would have more than 10 items
--   ST003 wear logged by someone who does not own the outfit
-- =====================================================================================

-- ---------- 1. CHECK constraints ---------------------------------------------------------
-- "~ '\S'" = contains at least one non-whitespace character (so "   " is rejected)
ALTER TABLE "ClothingItem" ADD CONSTRAINT "ClothingItem_name_not_blank" CHECK ("name" ~ '\S');
ALTER TABLE "ClothingItem" ADD CONSTRAINT "ClothingItem_colors_not_empty"
  CHECK ("colors" IS NOT NULL AND cardinality("colors") >= 1);
ALTER TABLE "Outfit" ADD CONSTRAINT "Outfit_name_not_blank" CHECK ("name" ~ '\S');
-- CURRENT_DATE is evaluated when the row is written, so past rows never become invalid
ALTER TABLE "OutfitWear" ADD CONSTRAINT "OutfitWear_wornOn_not_future" CHECK ("wornOn" <= CURRENT_DATE);

-- ---------- 2. Trigger: keep updatedAt current on every UPDATE ---------------------------
-- Works for any client (old Express app, raw SQL), not only Prisma's @updatedAt.
-- Columns are "timestamp without time zone" holding UTC (Prisma's convention), hence AT TIME ZONE 'UTC'.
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

-- ---------- 3. Trigger: an outfit may only contain its owner's items ---------------------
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

-- ---------- 4. Trigger: an outfit has at most 10 items ----------------------------------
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

-- ---------- 5. Trigger: a wear is logged by the outfit's owner ---------------------------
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

-- ---------- 6. Derived data: wearCount / lastWornAt --------------------------------------
-- Recalculates (never increments) so the numbers are always exactly what the tables say:
--   wearCount  = number of distinct days on which an outfit containing the item was worn
--   lastWornAt = the most recent of those days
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

-- A wear was logged, edited or deleted -> recalculate every item of the affected outfit(s)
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

-- An item was added to / removed from an outfit -> its wear history changes too.
-- Also needed when an outfit is deleted: the cascade removes its item links before its wears,
-- so the OutfitWear trigger alone would no longer find which items to recalculate.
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

-- ---------- 7. Views ------------------------------------------------------------------
-- One row per user with their wardrobe numbers (users with nothing get zeros)
CREATE VIEW "WardrobeStats" AS
SELECT
  u.id                                                        AS "userId",
  coalesce(i.total, 0)                                        AS "totalItems",
  coalesce(i.tops, 0)                                         AS "tops",
  coalesce(i.bottoms, 0)                                      AS "bottoms",
  coalesce(i.dresses, 0)                                      AS "dresses",
  coalesce(i.outerwear, 0)                                    AS "outerwear",
  coalesce(i.footwear, 0)                                     AS "footwear",
  coalesce(i.accessories, 0)                                  AS "accessories",
  coalesce(i.other, 0)                                        AS "other",
  coalesce(o.total, 0)                                        AS "totalOutfits",
  coalesce(o.favorites, 0)                                    AS "favoriteOutfits",
  coalesce(w.total, 0)                                        AS "totalWears"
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

-- Items that have never been worn (candidates to wear more, or to donate)
CREATE VIEW "UnwornItems" AS
SELECT id, "userId", name, category, styles, colors, seasons, "imageUrl", "createdAt", "updatedAt"
FROM "ClothingItem"
WHERE "wearCount" = 0;

-- ---------- 8. Stored function: Surprise Me ---------------------------------------------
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

-- Same rules as the API's Surprise Me: a top AND a bottom are required, outerwear and
-- footwear are added when available. Returns the ids in display order
-- [outerwear?, top, bottom, footwear?], or an empty array if there is no top or no bottom.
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