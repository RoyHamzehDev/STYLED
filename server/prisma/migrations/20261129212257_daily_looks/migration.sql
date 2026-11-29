-- CreateEnum
CREATE TYPE "PostVisibility" AS ENUM ('PRIVATE', 'FOLLOWERS', 'PUBLIC');

-- CreateTable
CREATE TABLE "OutfitPost" (
    "id" SERIAL NOT NULL,
    "imagePublicId" TEXT NOT NULL,
    "caption" TEXT,
    "postedOn" DATE NOT NULL DEFAULT CURRENT_DATE,
    "visibility" "PostVisibility" NOT NULL DEFAULT 'PRIVATE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" INTEGER NOT NULL,
    "outfitId" INTEGER NOT NULL,
    "wearId" INTEGER NOT NULL,

    CONSTRAINT "OutfitPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostItem" (
    "postId" INTEGER NOT NULL,
    "clothingItemId" INTEGER NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "PostItem_pkey" PRIMARY KEY ("postId","clothingItemId")
);

-- CreateIndex
CREATE UNIQUE INDEX "OutfitPost_wearId_key" ON "OutfitPost"("wearId");

-- CreateIndex
CREATE INDEX "OutfitPost_outfitId_idx" ON "OutfitPost"("outfitId");

-- CreateIndex
CREATE UNIQUE INDEX "OutfitPost_userId_postedOn_key" ON "OutfitPost"("userId", "postedOn");

-- CreateIndex
CREATE INDEX "PostItem_clothingItemId_idx" ON "PostItem"("clothingItemId");

-- AddForeignKey
ALTER TABLE "OutfitPost" ADD CONSTRAINT "OutfitPost_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutfitPost" ADD CONSTRAINT "OutfitPost_outfitId_fkey" FOREIGN KEY ("outfitId") REFERENCES "Outfit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutfitPost" ADD CONSTRAINT "OutfitPost_wearId_fkey" FOREIGN KEY ("wearId") REFERENCES "OutfitWear"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostItem" ADD CONSTRAINT "PostItem_postId_fkey" FOREIGN KEY ("postId") REFERENCES "OutfitPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostItem" ADD CONSTRAINT "PostItem_clothingItemId_fkey" FOREIGN KEY ("clothingItemId") REFERENCES "ClothingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================================
-- Hand-written business logic for Daily Looks (same conventions as db_business_logic):
--   ST004 the post's outfit, wear or an item belongs to another user
--   ST005 the post's wear is not a wear of the post's outfit
-- Everything is additive: two new tables, nothing existing is changed.
-- =====================================================================================

-- ---------- 1. CHECK constraints ---------------------------------------------------------
ALTER TABLE "OutfitPost" ADD CONSTRAINT "OutfitPost_caption_length"
  CHECK ("caption" IS NULL OR char_length("caption") <= 300);

-- Social features (followers, public feed) do not exist yet, so no post may be anything but
-- PRIVATE. Enforced here and not only in the API: whatever writes to the table, a selfie cannot
-- become visible to others by accident. Opening the feed later = dropping this one constraint.
ALTER TABLE "OutfitPost" ADD CONSTRAINT "OutfitPost_visibility_private_only"
  CHECK ("visibility" = 'PRIVATE');

ALTER TABLE "PostItem" ADD CONSTRAINT "PostItem_confidence_range"
  CHECK ("confidence" >= 0 AND "confidence" <= 1);

-- ---------- 2. Trigger: a post only references its owner's outfit and wear ---------------
-- Also sets postedOn to the wear's day, so "one Daily Look per day" means per day worn.
CREATE FUNCTION styled_check_post_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  outfit_owner integer;
  wear_row     "OutfitWear"%ROWTYPE;
BEGIN
  SELECT "userId" INTO outfit_owner FROM "Outfit" WHERE id = NEW."outfitId";
  SELECT * INTO wear_row FROM "OutfitWear" WHERE id = NEW."wearId";

  -- Missing rows are left to the foreign keys
  IF outfit_owner IS NULL OR wear_row.id IS NULL THEN
    RETURN NEW;
  END IF;

  IF outfit_owner <> NEW."userId" OR wear_row."userId" <> NEW."userId" THEN
    RAISE EXCEPTION 'STYLED_POST_NOT_OWNED: outfit % or wear % does not belong to user %',
      NEW."outfitId", NEW."wearId", NEW."userId"
      USING ERRCODE = 'ST004';
  END IF;

  IF wear_row."outfitId" <> NEW."outfitId" THEN
    RAISE EXCEPTION 'STYLED_POST_WEAR_MISMATCH: wear % is not a wear of outfit %', NEW."wearId", NEW."outfitId"
      USING ERRCODE = 'ST005';
  END IF;

  NEW."postedOn" := wear_row."wornOn";
  RETURN NEW;
END;
$$;

CREATE TRIGGER "OutfitPost_check_owner" BEFORE INSERT OR UPDATE OF "userId", "outfitId", "wearId" ON "OutfitPost"
  FOR EACH ROW EXECUTE FUNCTION styled_check_post_owner();

-- ---------- 3. Trigger: a post only tags its owner's clothing items ----------------------
CREATE FUNCTION styled_check_post_item_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  post_owner integer;
  item_owner integer;
BEGIN
  SELECT "userId" INTO post_owner FROM "OutfitPost" WHERE id = NEW."postId";
  SELECT "userId" INTO item_owner FROM "ClothingItem" WHERE id = NEW."clothingItemId";
  IF post_owner IS NOT NULL AND item_owner IS NOT NULL AND post_owner <> item_owner THEN
    RAISE EXCEPTION 'STYLED_POST_ITEM_NOT_OWNED: item % does not belong to the owner of post %',
      NEW."clothingItemId", NEW."postId"
      USING ERRCODE = 'ST004';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "PostItem_check_owner" BEFORE INSERT OR UPDATE ON "PostItem"
  FOR EACH ROW EXECUTE FUNCTION styled_check_post_item_owner();

-- ---------- 4. Trigger: deleting a post deletes the wear it logged -----------------------
-- The wear's own AFTER DELETE trigger (db_business_logic) then recalculates wearCount and
-- lastWornAt of the outfit's items. When the post is deleted BECAUSE its wear (or outfit)
-- was deleted, the wear is already gone and this DELETE simply matches nothing.
CREATE FUNCTION styled_delete_post_wear() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "OutfitWear" WHERE id = OLD."wearId";
  RETURN NULL;
END;
$$;

CREATE TRIGGER "OutfitPost_delete_wear" AFTER DELETE ON "OutfitPost"
  FOR EACH ROW EXECUTE FUNCTION styled_delete_post_wear();

-- ---------- 5. updatedAt, with the function from db_business_logic -----------------------
CREATE TRIGGER "OutfitPost_set_updated_at" BEFORE UPDATE ON "OutfitPost"
  FOR EACH ROW EXECUTE FUNCTION styled_set_updated_at();
