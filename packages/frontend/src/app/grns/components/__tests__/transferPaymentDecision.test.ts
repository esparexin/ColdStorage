import { describe, expect, it } from 'vitest';
import { validateTransferPayment } from '../internalMovementPayload.helper';

describe('validateTransferPayment', () => {
  it('permits transfer when there is zero pending balance', () => {
    expect(validateTransferPayment('AGREED_PENDING', 0, 0)).toBeNull();
    expect(validateTransferPayment('SETTLE_NOW', 0, 0)).toBeNull();
  });

  it('permits AGREED_PENDING (Pay Later) without requiring payment during transfer', () => {
    expect(validateTransferPayment('AGREED_PENDING', 0, 1500)).toBeNull();
    expect(validateTransferPayment('AGREED_PENDING')).toBeNull();
  });

  it('permits SETTLE_NOW without requiring payment during transfer', () => {
    expect(validateTransferPayment('SETTLE_NOW', 0, 1500)).toBeNull();
    expect(validateTransferPayment('SETTLE_NOW')).toBeNull();
  });

  it('rejects payment amount exceeding pending balance if amount is provided', () => {
    const error = validateTransferPayment('SETTLE_NOW', 2000, 1500);
    expect(error).toContain('Payment cannot exceed pending balance of ₹1,500.');
  });

  it('rejects invalid payment decision string', () => {
    expect(validateTransferPayment('INVALID_DECISION')).toBe('Invalid payment decision.');
  });
});

