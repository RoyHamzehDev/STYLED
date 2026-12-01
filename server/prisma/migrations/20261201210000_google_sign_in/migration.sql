-- Sign in with Google.
-- Additive and backward compatible: dropping NOT NULL and adding nullable columns cannot break
-- existing readers or writers, and every existing row has a passwordHash, so it satisfies the
-- new CHECK.

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL,
ADD COLUMN     "avatarUrl" TEXT,
ADD COLUMN     "googleId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");

-- =====================================================================================
-- Hand-written part (Prisma's schema language cannot express CHECK constraints)
-- =====================================================================================

-- Every user must be able to log in somehow: a password, a linked Google account, or both.
ALTER TABLE "User" ADD CONSTRAINT "User_has_login_method"
  CHECK ("passwordHash" IS NOT NULL OR "googleId" IS NOT NULL);

-- A Google id is NULL or a real value, never an empty string (which would count as "linked")
ALTER TABLE "User" ADD CONSTRAINT "User_googleId_not_blank"
  CHECK ("googleId" IS NULL OR btrim("googleId") <> '');
