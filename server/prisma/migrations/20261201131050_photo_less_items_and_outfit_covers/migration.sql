-- AlterTable
ALTER TABLE "ClothingItem" ALTER COLUMN "imageUrl" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Outfit" ADD COLUMN     "coverImagePublicId" TEXT;

-- =====================================================================================
-- Hand-written part. Additive and backward compatible: dropping NOT NULL and adding a
-- nullable column cannot break existing readers or writers, and every existing row
-- satisfies the new CHECK (checked before writing this migration: 0 violations).
-- =====================================================================================

-- ---------- 1. A missing photo is NULL, never an empty string ----------------------------
-- NULL has one meaning ("needs photo"), so the API, the view below and the client can all
-- test "imageUrl IS NULL" without also having to think about '' or '   '.
ALTER TABLE "ClothingItem" ADD CONSTRAINT "ClothingItem_imageUrl_not_blank"
  CHECK ("imageUrl" IS NULL OR btrim("imageUrl") <> '');

-- ---------- 2. WardrobeStats: how many items still need a photo --------------------------
-- CREATE OR REPLACE VIEW may only ADD columns at the end, so the existing columns keep their
-- names, order and types and every current reader of the view keeps working.
CREATE OR REPLACE VIEW "WardrobeStats" AS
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
  coalesce(w.total, 0)                                        AS "totalWears",
  coalesce(i.without_photo, 0)                                AS "itemsWithoutPhoto"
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
         (count(*) FILTER (WHERE category = 'OTHER'))::integer       AS other,
         (count(*) FILTER (WHERE "imageUrl" IS NULL))::integer       AS without_photo
  FROM "ClothingItem" GROUP BY "userId"
) i ON i."userId" = u.id
LEFT JOIN (
  SELECT "userId", count(*)::integer AS total, (count(*) FILTER (WHERE "isFavorite"))::integer AS favorites
  FROM "Outfit" GROUP BY "userId"
) o ON o."userId" = u.id
LEFT JOIN (
  SELECT "userId", count(*)::integer AS total FROM "OutfitWear" GROUP BY "userId"
) w ON w."userId" = u.id;
