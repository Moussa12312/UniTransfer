import { describe, expect, it } from 'vitest';
import {
  LIQUIDITY_REQUEST_STATUS,
  TICKET_STATUS,
  TRANSFER_STATUS,
} from './enums';
import {
  canTransitionLiquidityRequest,
  canTransitionTicket,
  canTransitionTransfer,
} from './state-machines';

describe('Business State Machines (Section 14 & 20)', () => {
  it('prevents paying a transfer before availability and prevents double payment', () => {
    expect(
      canTransitionTransfer(
        TRANSFER_STATUS.FUNDS_RECEIVED_ORIGIN,
        TRANSFER_STATUS.PAID,
      ),
    ).toBe(false);
    expect(
      canTransitionTransfer(
        TRANSFER_STATUS.PENDING_DESTINATION_SETTLEMENT,
        TRANSFER_STATUS.PAID,
      ),
    ).toBe(false);
    expect(
      canTransitionTransfer(TRANSFER_STATUS.PAID, TRANSFER_STATUS.PAID),
    ).toBe(false);
    expect(
      canTransitionTransfer(TRANSFER_STATUS.PAID, TRANSFER_STATUS.CANCELLED),
    ).toBe(false);
  });

  it('enforces valid ticket validation flow without allowing reuse of consumed or expired tickets', () => {
    expect(
      canTransitionTicket(TICKET_STATUS.VALID, TICKET_STATUS.PRESENTED_VALIDATED),
    ).toBe(true);
    expect(
      canTransitionTicket(TICKET_STATUS.PRESENTED_VALIDATED, TICKET_STATUS.CONSUMED),
    ).toBe(true);
    expect(
      canTransitionTicket(TICKET_STATUS.CONSUMED, TICKET_STATUS.PRESENTED_VALIDATED),
    ).toBe(false);
    expect(
      canTransitionTicket(TICKET_STATUS.EXPIRED, TICKET_STATUS.PRESENTED_VALIDATED),
    ).toBe(false);
  });

  it('enforces dispute lock on internal liquidity requests until owner resolution', () => {
    expect(
      canTransitionLiquidityRequest(
        LIQUIDITY_REQUEST_STATUS.HANDOVER_DECLARED,
        LIQUIDITY_REQUEST_STATUS.DISPUTED,
      ),
    ).toBe(true);
    expect(
      canTransitionLiquidityRequest(
        LIQUIDITY_REQUEST_STATUS.DISPUTED,
        LIQUIDITY_REQUEST_STATUS.ACCEPTED_RESERVED,
      ),
    ).toBe(false);
    expect(
      canTransitionLiquidityRequest(
        LIQUIDITY_REQUEST_STATUS.DISPUTED,
        LIQUIDITY_REQUEST_STATUS.FINALIZED,
      ),
    ).toBe(true);
    expect(
      canTransitionLiquidityRequest(
        LIQUIDITY_REQUEST_STATUS.DISPUTED,
        LIQUIDITY_REQUEST_STATUS.CANCELLED,
      ),
    ).toBe(true);
  });
});
