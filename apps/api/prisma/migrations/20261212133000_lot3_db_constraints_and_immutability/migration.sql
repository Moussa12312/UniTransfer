-- Lot 3 (Audit M5) : Contraintes d'integrite metier, unicite partielle et immuabilite renforcee

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'corridor_distinct_countries_chk') THEN
    ALTER TABLE "Corridor"
      ADD CONSTRAINT corridor_distinct_countries_chk
      CHECK ("originCountryId" <> "destinationCountryId");
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'corridor_min_le_max_chk') THEN
    ALTER TABLE "Corridor"
      ADD CONSTRAINT corridor_min_le_max_chk
      CHECK ("minAmountOriginMinor" <= "maxAmountOriginMinor");
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exchange_rate_positive_chk') THEN
    ALTER TABLE "ExchangeRate"
      ADD CONSTRAINT exchange_rate_positive_chk
      CHECK ("rate" > 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'liquidity_reserved_le_calc_chk') THEN
    ALTER TABLE "LiquidityAccount"
      ADD CONSTRAINT liquidity_reserved_le_calc_chk
      CHECK ("reservedBalanceMinor" <= "calculatedBalanceMinor");
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "ExchangeRate_one_active_per_corridor_idx"
  ON "ExchangeRate" ("corridorId")
  WHERE "isActive" = true;

CREATE UNIQUE INDEX IF NOT EXISTS "FeeCommissionRule_one_active_per_corridor_idx"
  ON "FeeCommissionRule" ("corridorId")
  WHERE "isActive" = true;

CREATE OR REPLACE FUNCTION public.prevent_mutation_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Modification ou suppression interdite sur la table immuable %', TG_TABLE_NAME;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_truncate_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE interdit sur la table immuable %', TG_TABLE_NAME;
END;
$$;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['TransferFinancialSnapshot', 'Payout'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = lower(tbl) || '_immutable_trg') THEN
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation_immutable()',
        lower(tbl) || '_immutable_trg',
        tbl
      );
    END IF;
  END LOOP;

  FOREACH tbl IN ARRAY ARRAY['AuditLog', 'CashMovement', 'TransferEvent', 'TransferFinancialSnapshot', 'Payout'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = lower(tbl) || '_no_truncate_trg') THEN
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION public.prevent_truncate_immutable()',
        lower(tbl) || '_no_truncate_trg',
        tbl
      );
    END IF;
  END LOOP;
END $$;
