-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('OWNER', 'OPERATOR');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'BLOCKED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "PaymentMethodCategory" AS ENUM ('CASH', 'MOBILE_MONEY', 'BANK', 'OTHER');

-- CreateEnum
CREATE TYPE "CorridorStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "WithdrawalMode" AS ENUM ('DIRECT', 'TICKET');

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('DRAFT', 'FUNDS_RECEIVED_ORIGIN', 'PENDING_DESTINATION_SETTLEMENT', 'AVAILABLE_FOR_PAYOUT', 'TICKET_ISSUED', 'TICKET_VALIDATED', 'PAYOUT_IN_PROGRESS', 'PAID', 'UNDER_REVIEW', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('CREATED', 'VALID', 'PRESENTED_VALIDATED', 'CONSUMED', 'EXPIRED', 'CANCELLED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "CashMovementType" AS ENUM ('OPENING_DECLARATION', 'DEPOSIT_SUPPLY', 'TRANSFER_ORIGIN_IN', 'TRANSFER_PAYOUT_OUT', 'INTERNAL_LIQUIDITY_OUT', 'INTERNAL_LIQUIDITY_IN', 'OWNER_REMITTANCE', 'PARTNER_RETURN', 'AUTHORIZED_EXPENSE', 'ADJUSTMENT_CORRECTION');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'RELEASED', 'CONSUMED');

-- CreateEnum
CREATE TYPE "DeclarationType" AS ENUM ('OPENING', 'RECONCILIATION');

-- CreateEnum
CREATE TYPE "DeclarationStatus" AS ENUM ('PENDING_REVIEW', 'VERIFIED', 'DISCREPANCY_FLAGGED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "LiquidityRequestStatus" AS ENUM ('DRAFT', 'SENT', 'PARTIAL_PROPOSED', 'ACCEPTED_RESERVED', 'REJECTED', 'HANDOVER_DECLARED', 'RECEIPT_CONFIRMED', 'FINALIZED', 'DISPUTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'UNDER_INVESTIGATION', 'RESOLVED_CONFIRMED', 'RESOLVED_CORRECTED', 'RESOLVED_CANCELLED');

-- CreateEnum
CREATE TYPE "ReceiptDocumentType" AS ENUM ('TRANSFER_CREATION', 'TRANSFER_PAYOUT', 'WITHDRAWAL_TICKET', 'CASH_MOVEMENT');

-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('TRANSFER', 'PAYOUT', 'TICKET', 'CASHBOX_DEPOSIT', 'LIQUIDITY_REQUEST', 'ALERT_ANOMALY', 'SECURITY', 'ADMIN_MESSAGE');

-- CreateEnum
CREATE TYPE "NotificationSeverity" AS ENUM ('INFO', 'WARNING', 'SUCCESS', 'CRITICAL');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'SMS', 'EMAIL', 'PUSH');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "operatorCode" TEXT,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "phone" TEXT,
    "role" "UserRole" NOT NULL,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "countryId" TEXT,
    "agencyId" TEXT,
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "mfaSecretEncrypted" TEXT,
    "liquidityBlocked" BOOLEAN NOT NULL DEFAULT false,
    "liquidityBlockReason" TEXT,
    "liquidityBlockedAt" TIMESTAMP(3),
    "liquidityBlockedById" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permission" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPermissionOverride" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPermissionOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "deviceLabel" TEXT,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "eventType" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecurityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Country" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dialCode" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "defaultLocale" TEXT NOT NULL DEFAULT 'fr-FR',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "operationalRules" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Country_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Currency" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "decimals" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Currency_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "CountryCurrency" (
    "countryId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CountryCurrency_pkey" PRIMARY KEY ("countryId","currencyCode")
);

-- CreateTable
CREATE TABLE "Agency" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "countryId" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address" TEXT,
    "phone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Agency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentMethod" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "PaymentMethodCategory" NOT NULL,
    "countryId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "providerName" TEXT,
    "configEncryptedJson" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "alwaysRequireProof" BOOLEAN NOT NULL DEFAULT false,
    "proofThresholdMinor" BIGINT NOT NULL DEFAULT 0,
    "maxOperationMinor" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentMethod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgencyPaymentMethod" (
    "agencyId" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgencyPaymentMethod_pkey" PRIMARY KEY ("agencyId","paymentMethodId")
);

-- CreateTable
CREATE TABLE "OperatorPaymentMethod" (
    "userId" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OperatorPaymentMethod_pkey" PRIMARY KEY ("userId","paymentMethodId")
);

-- CreateTable
CREATE TABLE "Corridor" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "originCountryId" TEXT NOT NULL,
    "destinationCountryId" TEXT NOT NULL,
    "originCurrencyCode" TEXT NOT NULL,
    "destinationCurrencyCode" TEXT NOT NULL,
    "status" "CorridorStatus" NOT NULL DEFAULT 'ACTIVE',
    "allowedWithdrawalModes" "WithdrawalMode"[] DEFAULT ARRAY['DIRECT', 'TICKET']::"WithdrawalMode"[],
    "autoAvailableOnOriginReceipt" BOOLEAN NOT NULL DEFAULT true,
    "allowDestinationMethodSwitch" BOOLEAN NOT NULL DEFAULT true,
    "ticketValidityMinutes" INTEGER NOT NULL DEFAULT 1440,
    "minAmountOriginMinor" BIGINT NOT NULL DEFAULT 1,
    "maxAmountOriginMinor" BIGINT NOT NULL,
    "kycRequirementsJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Corridor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExchangeRate" (
    "id" TEXT NOT NULL,
    "corridorId" TEXT NOT NULL,
    "rate" DECIMAL(18,8) NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeeCommissionRule" (
    "id" TEXT NOT NULL,
    "corridorId" TEXT NOT NULL,
    "feeFixedOriginMinor" BIGINT NOT NULL DEFAULT 0,
    "feePercentBps" INTEGER NOT NULL DEFAULT 0,
    "commissionFixedOriginMinor" BIGINT NOT NULL DEFAULT 0,
    "commissionPercentBps" INTEGER NOT NULL DEFAULT 0,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeCommissionRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperationalLimit" (
    "id" TEXT NOT NULL,
    "countryId" TEXT,
    "currencyCode" TEXT,
    "paymentMethodId" TEXT,
    "agencyId" TEXT,
    "operatorId" TEXT,
    "maxPerLiquidityTransferMinor" BIGINT,
    "maxLiquidityTransfersPerDay" INTEGER,
    "maxLiquidityBalanceMinor" BIGINT,
    "confirmationDelayMinutes" INTEGER NOT NULL DEFAULT 120,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OperationalLimit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerParty" (
    "id" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "countryId" TEXT NOT NULL,
    "idType" TEXT,
    "idNumber" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerParty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transfer" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "corridorId" TEXT NOT NULL,
    "originCountryId" TEXT NOT NULL,
    "destinationCountryId" TEXT NOT NULL,
    "originAgencyId" TEXT NOT NULL,
    "originOperatorId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "beneficiaryId" TEXT NOT NULL,
    "originPaymentMethodId" TEXT NOT NULL,
    "plannedDestPaymentMethodId" TEXT,
    "withdrawalMode" "WithdrawalMode" NOT NULL DEFAULT 'DIRECT',
    "status" "TransferStatus" NOT NULL DEFAULT 'FUNDS_RECEIVED_ORIGIN',
    "originReceivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "availableAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransferFinancialSnapshot" (
    "id" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "originCurrencyCode" TEXT NOT NULL,
    "destinationCurrencyCode" TEXT NOT NULL,
    "originDecimals" INTEGER NOT NULL,
    "destinationDecimals" INTEGER NOT NULL,
    "principalOriginMinor" BIGINT NOT NULL,
    "feeOriginMinor" BIGINT NOT NULL,
    "totalPaidOriginMinor" BIGINT NOT NULL,
    "commissionOriginMinor" BIGINT NOT NULL,
    "exchangeRate" DECIMAL(18,8) NOT NULL,
    "grossDestinationMinor" BIGINT NOT NULL,
    "netPayoutDestMinor" BIGINT NOT NULL,
    "exchangeRateId" TEXT,
    "feeRuleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransferFinancialSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransferEvent" (
    "id" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "fromStatus" "TransferStatus",
    "toStatus" "TransferStatus" NOT NULL,
    "actorId" TEXT,
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransferEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WithdrawalTicket" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "issuerOperatorId" TEXT NOT NULL,
    "issuerAgencyId" TEXT NOT NULL,
    "validatorOperatorId" TEXT,
    "validatorAgencyId" TEXT,
    "validatedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "TicketStatus" NOT NULL DEFAULT 'VALID',
    "qrPayload" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WithdrawalTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payout" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "ticketId" TEXT,
    "operatorId" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "beneficiaryIdVerified" BOOLEAN NOT NULL DEFAULT true,
    "beneficiaryIdType" TEXT,
    "beneficiaryIdNumber" TEXT,
    "proofReference" TEXT,
    "proofAttachmentId" TEXT,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentMethodChangeLog" (
    "id" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "oldPaymentMethodId" TEXT,
    "newPaymentMethodId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "beneficiaryConsent" BOOLEAN NOT NULL DEFAULT true,
    "additionalFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "operatorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentMethodChangeLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiquidityAccount" (
    "id" TEXT NOT NULL,
    "countryId" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "calculatedBalanceMinor" BIGINT NOT NULL DEFAULT 0,
    "reservedBalanceMinor" BIGINT NOT NULL DEFAULT 0,
    "verifiedBalanceMinor" BIGINT,
    "lowBalanceAlertMinor" BIGINT NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiquidityAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashMovement" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "liquidityAccountId" TEXT NOT NULL,
    "type" "CashMovementType" NOT NULL,
    "amountDeltaMinor" BIGINT NOT NULL,
    "balanceAfterMinor" BIGINT NOT NULL,
    "transactionGroupId" TEXT,
    "transferId" TEXT,
    "payoutId" TEXT,
    "liquidityRequestId" TEXT,
    "sourceOrDest" TEXT,
    "externalFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "reason" TEXT,
    "proofAttachmentId" TEXT,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundReservation" (
    "id" TEXT NOT NULL,
    "liquidityAccountId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "purpose" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FundReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BalanceDeclaration" (
    "id" TEXT NOT NULL,
    "liquidityAccountId" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "type" "DeclarationType" NOT NULL,
    "calculatedMinor" BIGINT NOT NULL,
    "declaredMinor" BIGINT NOT NULL,
    "discrepancyMinor" BIGINT NOT NULL,
    "source" TEXT,
    "note" TEXT,
    "proofAttachmentId" TEXT,
    "status" "DeclarationStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BalanceDeclaration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiquidityRequest" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "requesterOperatorId" TEXT NOT NULL,
    "targetOperatorId" TEXT NOT NULL,
    "countryId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "requestedAmountMinor" BIGINT NOT NULL,
    "proposedAmountMinor" BIGINT,
    "agreedAmountMinor" BIGINT,
    "externalFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "LiquidityRequestStatus" NOT NULL DEFAULT 'SENT',
    "reason" TEXT NOT NULL,
    "rejectionReason" TEXT,
    "proofReference" TEXT,
    "proofAttachmentId" TEXT,
    "handoverDeclaredAt" TIMESTAMP(3),
    "receiptConfirmedAt" TIMESTAMP(3),
    "finalizedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiquidityRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dispute" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "liquidityRequestId" TEXT,
    "transferId" TEXT,
    "openedById" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "resolvedById" TEXT,
    "resolutionNote" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Dispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptDocument" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "documentType" "ReceiptDocumentType" NOT NULL,
    "transferId" TEXT,
    "payoutId" TEXT,
    "cashMovementId" TEXT,
    "ticketId" TEXT,
    "storageKey" TEXT,
    "locale" TEXT NOT NULL DEFAULT 'fr-FR',
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceiptDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationTemplate" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'fr-FR',
    "countryCode" TEXT,
    "channel" "NotificationChannel" NOT NULL,
    "subject" TEXT,
    "bodyTemplate" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "severity" "NotificationSeverity" NOT NULL DEFAULT 'INFO',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "targetUrl" TEXT,
    "metadata" JSONB,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationDeliveryLog" (
    "id" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "recipient" TEXT NOT NULL,
    "templateCode" TEXT,
    "payloadSummary" TEXT NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "providerRef" TEXT,
    "errorMessage" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationDeliveryLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "actorRole" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "beforeJson" JSONB,
    "afterJson" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "processedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "key" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "responseCode" INTEGER,
    "responseBody" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_operatorCode_key" ON "User"("operatorCode");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_role_status_idx" ON "User"("role", "status");

-- CreateIndex
CREATE INDEX "User_countryId_agencyId_idx" ON "User"("countryId", "agencyId");

-- CreateIndex
CREATE UNIQUE INDEX "Permission_code_key" ON "Permission"("code");

-- CreateIndex
CREATE UNIQUE INDEX "UserPermissionOverride_userId_permissionId_key" ON "UserPermissionOverride"("userId", "permissionId");

-- CreateIndex
CREATE UNIQUE INDEX "UserSession_refreshTokenHash_key" ON "UserSession"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "UserSession_userId_revokedAt_idx" ON "UserSession"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "UserSession_expiresAt_idx" ON "UserSession"("expiresAt");

-- CreateIndex
CREATE INDEX "SecurityEvent_userId_createdAt_idx" ON "SecurityEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SecurityEvent_eventType_createdAt_idx" ON "SecurityEvent"("eventType", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Country_code_key" ON "Country"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Agency_code_key" ON "Agency"("code");

-- CreateIndex
CREATE INDEX "Agency_countryId_isActive_idx" ON "Agency"("countryId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethod_code_key" ON "PaymentMethod"("code");

-- CreateIndex
CREATE INDEX "PaymentMethod_countryId_currencyCode_isActive_idx" ON "PaymentMethod"("countryId", "currencyCode", "isActive");

-- CreateIndex
CREATE INDEX "Corridor_status_idx" ON "Corridor"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Corridor_originCountryId_destinationCountryId_originCurrenc_key" ON "Corridor"("originCountryId", "destinationCountryId", "originCurrencyCode", "destinationCurrencyCode");

-- CreateIndex
CREATE INDEX "ExchangeRate_corridorId_isActive_effectiveFrom_idx" ON "ExchangeRate"("corridorId", "isActive", "effectiveFrom");

-- CreateIndex
CREATE INDEX "FeeCommissionRule_corridorId_isActive_effectiveFrom_idx" ON "FeeCommissionRule"("corridorId", "isActive", "effectiveFrom");

-- CreateIndex
CREATE INDEX "OperationalLimit_countryId_agencyId_operatorId_isActive_idx" ON "OperationalLimit"("countryId", "agencyId", "operatorId", "isActive");

-- CreateIndex
CREATE INDEX "CustomerParty_phone_idx" ON "CustomerParty"("phone");

-- CreateIndex
CREATE INDEX "CustomerParty_lastName_firstName_idx" ON "CustomerParty"("lastName", "firstName");

-- CreateIndex
CREATE UNIQUE INDEX "Transfer_reference_key" ON "Transfer"("reference");

-- CreateIndex
CREATE INDEX "Transfer_status_destinationCountryId_idx" ON "Transfer"("status", "destinationCountryId");

-- CreateIndex
CREATE INDEX "Transfer_originOperatorId_createdAt_idx" ON "Transfer"("originOperatorId", "createdAt");

-- CreateIndex
CREATE INDEX "Transfer_corridorId_createdAt_idx" ON "Transfer"("corridorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TransferFinancialSnapshot_transferId_key" ON "TransferFinancialSnapshot"("transferId");

-- CreateIndex
CREATE INDEX "TransferEvent_transferId_createdAt_idx" ON "TransferEvent"("transferId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WithdrawalTicket_code_key" ON "WithdrawalTicket"("code");

-- CreateIndex
CREATE INDEX "WithdrawalTicket_transferId_status_idx" ON "WithdrawalTicket"("transferId", "status");

-- CreateIndex
CREATE INDEX "WithdrawalTicket_expiresAt_status_idx" ON "WithdrawalTicket"("expiresAt", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Payout_reference_key" ON "Payout"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "Payout_transferId_key" ON "Payout"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "Payout_ticketId_key" ON "Payout"("ticketId");

-- CreateIndex
CREATE INDEX "Payout_operatorId_paidAt_idx" ON "Payout"("operatorId", "paidAt");

-- CreateIndex
CREATE INDEX "Payout_agencyId_paidAt_idx" ON "Payout"("agencyId", "paidAt");

-- CreateIndex
CREATE INDEX "PaymentMethodChangeLog_transferId_idx" ON "PaymentMethodChangeLog"("transferId");

-- CreateIndex
CREATE INDEX "LiquidityAccount_operatorId_isActive_idx" ON "LiquidityAccount"("operatorId", "isActive");

-- CreateIndex
CREATE INDEX "LiquidityAccount_countryId_currencyCode_idx" ON "LiquidityAccount"("countryId", "currencyCode");

-- CreateIndex
CREATE UNIQUE INDEX "LiquidityAccount_countryId_agencyId_operatorId_currencyCode_key" ON "LiquidityAccount"("countryId", "agencyId", "operatorId", "currencyCode", "paymentMethodId");

-- CreateIndex
CREATE UNIQUE INDEX "CashMovement_reference_key" ON "CashMovement"("reference");

-- CreateIndex
CREATE INDEX "CashMovement_liquidityAccountId_createdAt_idx" ON "CashMovement"("liquidityAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "CashMovement_transactionGroupId_idx" ON "CashMovement"("transactionGroupId");

-- CreateIndex
CREATE INDEX "CashMovement_type_createdAt_idx" ON "CashMovement"("type", "createdAt");

-- CreateIndex
CREATE INDEX "FundReservation_liquidityAccountId_status_idx" ON "FundReservation"("liquidityAccountId", "status");

-- CreateIndex
CREATE INDEX "FundReservation_referenceId_idx" ON "FundReservation"("referenceId");

-- CreateIndex
CREATE INDEX "BalanceDeclaration_liquidityAccountId_createdAt_idx" ON "BalanceDeclaration"("liquidityAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "BalanceDeclaration_status_idx" ON "BalanceDeclaration"("status");

-- CreateIndex
CREATE UNIQUE INDEX "LiquidityRequest_reference_key" ON "LiquidityRequest"("reference");

-- CreateIndex
CREATE INDEX "LiquidityRequest_requesterOperatorId_status_idx" ON "LiquidityRequest"("requesterOperatorId", "status");

-- CreateIndex
CREATE INDEX "LiquidityRequest_targetOperatorId_status_idx" ON "LiquidityRequest"("targetOperatorId", "status");

-- CreateIndex
CREATE INDEX "LiquidityRequest_countryId_status_idx" ON "LiquidityRequest"("countryId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Dispute_reference_key" ON "Dispute"("reference");

-- CreateIndex
CREATE INDEX "Dispute_status_createdAt_idx" ON "Dispute"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Attachment_storageKey_key" ON "Attachment"("storageKey");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptDocument_reference_key" ON "ReceiptDocument"("reference");

-- CreateIndex
CREATE INDEX "ReceiptDocument_transferId_idx" ON "ReceiptDocument"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationTemplate_code_locale_channel_key" ON "NotificationTemplate"("code", "locale", "channel");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_status_createdAt_idx" ON "NotificationDeliveryLog"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_processedAt_createdAt_idx" ON "OutboxEvent"("processedAt", "createdAt");

-- CreateIndex
CREATE INDEX "IdempotencyKey_expiresAt_idx" ON "IdempotencyKey"("expiresAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPermissionOverride" ADD CONSTRAINT "UserPermissionOverride_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPermissionOverride" ADD CONSTRAINT "UserPermissionOverride_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSession" ADD CONSTRAINT "UserSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityEvent" ADD CONSTRAINT "SecurityEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CountryCurrency" ADD CONSTRAINT "CountryCurrency_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CountryCurrency" ADD CONSTRAINT "CountryCurrency_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "Currency"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Agency" ADD CONSTRAINT "Agency_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "Currency"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyPaymentMethod" ADD CONSTRAINT "AgencyPaymentMethod_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyPaymentMethod" ADD CONSTRAINT "AgencyPaymentMethod_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorPaymentMethod" ADD CONSTRAINT "OperatorPaymentMethod_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorPaymentMethod" ADD CONSTRAINT "OperatorPaymentMethod_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Corridor" ADD CONSTRAINT "Corridor_originCountryId_fkey" FOREIGN KEY ("originCountryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Corridor" ADD CONSTRAINT "Corridor_destinationCountryId_fkey" FOREIGN KEY ("destinationCountryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExchangeRate" ADD CONSTRAINT "ExchangeRate_corridorId_fkey" FOREIGN KEY ("corridorId") REFERENCES "Corridor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeCommissionRule" ADD CONSTRAINT "FeeCommissionRule_corridorId_fkey" FOREIGN KEY ("corridorId") REFERENCES "Corridor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_corridorId_fkey" FOREIGN KEY ("corridorId") REFERENCES "Corridor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_originAgencyId_fkey" FOREIGN KEY ("originAgencyId") REFERENCES "Agency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_originOperatorId_fkey" FOREIGN KEY ("originOperatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "CustomerParty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_beneficiaryId_fkey" FOREIGN KEY ("beneficiaryId") REFERENCES "CustomerParty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_originPaymentMethodId_fkey" FOREIGN KEY ("originPaymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_plannedDestPaymentMethodId_fkey" FOREIGN KEY ("plannedDestPaymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferFinancialSnapshot" ADD CONSTRAINT "TransferFinancialSnapshot_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferEvent" ADD CONSTRAINT "TransferEvent_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalTicket" ADD CONSTRAINT "WithdrawalTicket_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalTicket" ADD CONSTRAINT "WithdrawalTicket_issuerOperatorId_fkey" FOREIGN KEY ("issuerOperatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalTicket" ADD CONSTRAINT "WithdrawalTicket_validatorOperatorId_fkey" FOREIGN KEY ("validatorOperatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "WithdrawalTicket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_proofAttachmentId_fkey" FOREIGN KEY ("proofAttachmentId") REFERENCES "Attachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethodChangeLog" ADD CONSTRAINT "PaymentMethodChangeLog_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityAccount" ADD CONSTRAINT "LiquidityAccount_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityAccount" ADD CONSTRAINT "LiquidityAccount_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityAccount" ADD CONSTRAINT "LiquidityAccount_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityAccount" ADD CONSTRAINT "LiquidityAccount_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "Currency"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityAccount" ADD CONSTRAINT "LiquidityAccount_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_liquidityAccountId_fkey" FOREIGN KEY ("liquidityAccountId") REFERENCES "LiquidityAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_proofAttachmentId_fkey" FOREIGN KEY ("proofAttachmentId") REFERENCES "Attachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundReservation" ADD CONSTRAINT "FundReservation_liquidityAccountId_fkey" FOREIGN KEY ("liquidityAccountId") REFERENCES "LiquidityAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceDeclaration" ADD CONSTRAINT "BalanceDeclaration_liquidityAccountId_fkey" FOREIGN KEY ("liquidityAccountId") REFERENCES "LiquidityAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceDeclaration" ADD CONSTRAINT "BalanceDeclaration_proofAttachmentId_fkey" FOREIGN KEY ("proofAttachmentId") REFERENCES "Attachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityRequest" ADD CONSTRAINT "LiquidityRequest_requesterOperatorId_fkey" FOREIGN KEY ("requesterOperatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityRequest" ADD CONSTRAINT "LiquidityRequest_targetOperatorId_fkey" FOREIGN KEY ("targetOperatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityRequest" ADD CONSTRAINT "LiquidityRequest_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityRequest" ADD CONSTRAINT "LiquidityRequest_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityRequest" ADD CONSTRAINT "LiquidityRequest_proofAttachmentId_fkey" FOREIGN KEY ("proofAttachmentId") REFERENCES "Attachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_liquidityRequestId_fkey" FOREIGN KEY ("liquidityRequestId") REFERENCES "LiquidityRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptDocument" ADD CONSTRAINT "ReceiptDocument_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

