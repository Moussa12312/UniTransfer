-- Re-audit N2 & N6 : changement de mot de passe force + fenetre de grace sur rotation refresh token
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "UserSession"
  ADD COLUMN IF NOT EXISTS "previousRefreshTokenHash" TEXT,
  ADD COLUMN IF NOT EXISTS "previousTokenGraceUntil" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "UserSession_previousRefreshTokenHash_idx"
  ON "UserSession" ("previousRefreshTokenHash")
  WHERE "previousRefreshTokenHash" IS NOT NULL;
