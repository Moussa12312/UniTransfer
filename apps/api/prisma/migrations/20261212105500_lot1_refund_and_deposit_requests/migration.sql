ALTER TYPE "CashMovementType" ADD VALUE IF NOT EXISTS 'TRANSFER_REFUND_OUT';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DepositRequestStatus') THEN
    CREATE TYPE "DepositRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
  END IF;
END $$;

ALTER TABLE "PaymentMethod"
  ADD COLUMN IF NOT EXISTS "depositApprovalThresholdMinor" BIGINT NOT NULL DEFAULT 500000;

CREATE TABLE IF NOT EXISTS "CashDepositRequest" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "liquidityAccountId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "source" TEXT NOT NULL,
    "referenceExternal" TEXT,
    "note" TEXT,
    "status" "DepositRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "cashMovementId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CashDepositRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CashDepositRequest_amount_positive" CHECK ("amountMinor" > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "CashDepositRequest_reference_key" ON "CashDepositRequest"("reference");
CREATE INDEX IF NOT EXISTS "CashDepositRequest_liquidityAccountId_status_idx" ON "CashDepositRequest"("liquidityAccountId", "status");
CREATE INDEX IF NOT EXISTS "CashDepositRequest_requestedById_createdAt_idx" ON "CashDepositRequest"("requestedById", "createdAt");
CREATE INDEX IF NOT EXISTS "CashDepositRequest_status_createdAt_idx" ON "CashDepositRequest"("status", "createdAt");

ALTER TABLE "CashDepositRequest"
  ADD CONSTRAINT "CashDepositRequest_liquidityAccountId_fkey"
  FOREIGN KEY ("liquidityAccountId") REFERENCES "LiquidityAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public."CashDepositRequest" ENABLE ROW LEVEL SECURITY;
