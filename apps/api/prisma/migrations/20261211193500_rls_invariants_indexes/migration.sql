-- Supabase / PostgreSQL hardening: RLS on all public tables, financial CHECK invariants,
-- append-only ledger triggers, and foreign-key covering indexes.
DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END $$;

ALTER TABLE "LiquidityAccount"
  ADD CONSTRAINT "LiquidityAccount_reserved_non_negative" CHECK ("reservedBalanceMinor" >= 0),
  ADD CONSTRAINT "LiquidityAccount_low_alert_non_negative" CHECK ("lowBalanceAlertMinor" >= 0);

ALTER TABLE "TransferFinancialSnapshot"
  ADD CONSTRAINT "TransferFinancialSnapshot_principal_positive" CHECK ("principalOriginMinor" > 0),
  ADD CONSTRAINT "TransferFinancialSnapshot_fee_non_negative" CHECK ("feeOriginMinor" >= 0),
  ADD CONSTRAINT "TransferFinancialSnapshot_net_positive" CHECK ("netPayoutDestMinor" > 0);

ALTER TABLE "Payout"
  ADD CONSTRAINT "Payout_amount_positive" CHECK ("amountMinor" > 0);

ALTER TABLE "FundReservation"
  ADD CONSTRAINT "FundReservation_amount_positive" CHECK ("amountMinor" > 0);

ALTER TABLE "LiquidityRequest"
  ADD CONSTRAINT "LiquidityRequest_amount_positive" CHECK ("requestedAmountMinor" > 0);

CREATE OR REPLACE FUNCTION public.prevent_immutable_record_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Les enregistrements financiers et journaux d''audit sont immuables (append-only)';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_immutable_record_mutation() FROM PUBLIC;

CREATE TRIGGER trg_auditlog_immutable
  BEFORE UPDATE OR DELETE ON public."AuditLog"
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_record_mutation();

CREATE TRIGGER trg_cashmovement_immutable
  BEFORE UPDATE OR DELETE ON public."CashMovement"
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_record_mutation();

CREATE TRIGGER trg_transferevent_immutable
  BEFORE UPDATE OR DELETE ON public."TransferEvent"
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_record_mutation();

CREATE INDEX IF NOT EXISTS "Transfer_senderId_idx" ON "Transfer"("senderId");
CREATE INDEX IF NOT EXISTS "Transfer_beneficiaryId_idx" ON "Transfer"("beneficiaryId");
CREATE INDEX IF NOT EXISTS "Transfer_originAgencyId_idx" ON "Transfer"("originAgencyId");
CREATE INDEX IF NOT EXISTS "Transfer_originPaymentMethodId_idx" ON "Transfer"("originPaymentMethodId");
CREATE INDEX IF NOT EXISTS "Transfer_plannedDestPaymentMethodId_idx" ON "Transfer"("plannedDestPaymentMethodId");
CREATE INDEX IF NOT EXISTS "Payout_paymentMethodId_idx" ON "Payout"("paymentMethodId");
CREATE INDEX IF NOT EXISTS "LiquidityAccount_agencyId_idx" ON "LiquidityAccount"("agencyId");
CREATE INDEX IF NOT EXISTS "LiquidityAccount_paymentMethodId_idx" ON "LiquidityAccount"("paymentMethodId");
CREATE INDEX IF NOT EXISTS "LiquidityRequest_paymentMethodId_idx" ON "LiquidityRequest"("paymentMethodId");
CREATE INDEX IF NOT EXISTS "Dispute_liquidityRequestId_idx" ON "Dispute"("liquidityRequestId");
CREATE INDEX IF NOT EXISTS "WithdrawalTicket_issuerOperatorId_idx" ON "WithdrawalTicket"("issuerOperatorId");
CREATE INDEX IF NOT EXISTS "WithdrawalTicket_validatorOperatorId_idx" ON "WithdrawalTicket"("validatorOperatorId");
CREATE INDEX IF NOT EXISTS "UserPermissionOverride_permissionId_idx" ON "UserPermissionOverride"("permissionId");
CREATE INDEX IF NOT EXISTS "AgencyPaymentMethod_paymentMethodId_idx" ON "AgencyPaymentMethod"("paymentMethodId");
CREATE INDEX IF NOT EXISTS "OperatorPaymentMethod_paymentMethodId_idx" ON "OperatorPaymentMethod"("paymentMethodId");
CREATE INDEX IF NOT EXISTS "CountryCurrency_currencyCode_idx" ON "CountryCurrency"("currencyCode");
CREATE INDEX IF NOT EXISTS "PaymentMethod_currencyCode_idx" ON "PaymentMethod"("currencyCode");
CREATE INDEX IF NOT EXISTS "LiquidityAccount_currencyCode_idx" ON "LiquidityAccount"("currencyCode");
CREATE INDEX IF NOT EXISTS "Payout_proofAttachmentId_idx" ON "Payout"("proofAttachmentId");
CREATE INDEX IF NOT EXISTS "CashMovement_proofAttachmentId_idx" ON "CashMovement"("proofAttachmentId");
CREATE INDEX IF NOT EXISTS "BalanceDeclaration_proofAttachmentId_idx" ON "BalanceDeclaration"("proofAttachmentId");
CREATE INDEX IF NOT EXISTS "LiquidityRequest_proofAttachmentId_idx" ON "LiquidityRequest"("proofAttachmentId");
CREATE INDEX IF NOT EXISTS "Corridor_destinationCountryId_idx" ON "Corridor"("destinationCountryId");
CREATE INDEX IF NOT EXISTS "User_agencyId_idx" ON "User"("agencyId");
