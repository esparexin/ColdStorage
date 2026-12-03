import { describe, it, expect, vi, afterEach } from 'vitest';
import mongoose from 'mongoose';
import { isTransientError, runInTransaction, withMongoRetry } from '../modules/common/mongo-retry.helper.js';

describe('Concurrency & Transaction Retry Governance', () => {
  it('correctly classifies transient MongoDB transaction errors', () => {
    expect(isTransientError({ hasErrorLabel: (l: string) => l === 'TransientTransactionError' })).toBe(true);
    expect(isTransientError({ code: 112 })).toBe(true);
    expect(isTransientError({ code: 251 })).toBe(true);
    expect(isTransientError({ message: 'WriteConflict occurred during transaction' })).toBe(true);

    // E11000 (duplicate key) is NOT transient and must not be retried into a false success
    expect(isTransientError({ code: 11000, message: 'E11000 duplicate key error' })).toBe(false);
    expect(isTransientError(new Error('Validation failed'))).toBe(false);
    expect(isTransientError(null)).toBe(false);
    expect(isTransientError(undefined)).toBe(false);
  });

  it('retries transient write conflicts and resolves on subsequent attempt', async () => {
    let callCount = 0;
    const transientErr = { code: 112, message: 'WriteConflict' };

    const result = await withMongoRetry(async () => {
      callCount += 1;
      if (callCount < 2) {
        throw transientErr;
      }
      return 'success';
    });

    expect(result).toBe('success');
    expect(callCount).toBe(2);
  });

  it('fails fast on non-transient error without unnecessary retry loops', async () => {
    let callCount = 0;
    const fatalErr = new Error('GRN already CLOSED');

    await expect(
      withMongoRetry(async () => {
        callCount += 1;
        throw fatalErr;
      }),
    ).rejects.toThrow('GRN already CLOSED');

    expect(callCount).toBe(1);
  });

  it('re-throws when transient errors exceed maximum allowed attempts', async () => {
    let callCount = 0;
    const transientErr = { code: 112, message: 'WriteConflict' };

    await expect(
      withMongoRetry(async () => {
        callCount += 1;
        throw transientErr;
      }, 2),
    ).rejects.toEqual(transientErr);

    expect(callCount).toBe(2);
  });
});

describe('runInTransaction lifecycle & retry parity', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockSession() {
    const session = {
      withTransaction: vi.fn(async (cb: () => Promise<void>) => cb()),
      endSession: vi.fn(async () => undefined),
    };
    const startSpy = vi.spyOn(mongoose, 'startSession').mockResolvedValueOnce(session as never);
    return { session, startSpy };
  }

  it('does not retry transient errors by default (retry: false) and always ends session', async () => {
    const { session, startSpy } = mockSession();
    const transientErr = { code: 112, message: 'WriteConflict' };
    let attempts = 0;

    await expect(
      runInTransaction(async () => {
        attempts += 1;
        throw transientErr;
      }),
    ).rejects.toEqual(transientErr);

    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(attempts).toBe(1);
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it('retries transient errors when retry: true and returns committed result before ending session', async () => {
    const { session } = mockSession();
    const transientErr = { code: 112, message: 'WriteConflict' };
    let attempts = 0;

    const result = await runInTransaction(
      async (s) => {
        expect(s).toBe(session);
        attempts += 1;
        if (attempts === 1) throw transientErr;
        return { ok: true, attempt: attempts };
      },
      { retry: true },
    );

    expect(result).toEqual({ ok: true, attempt: 2 });
    expect(session.withTransaction).toHaveBeenCalledTimes(2);
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it('does not retry E11000 duplicate-key errors even when retry: true and still ends session', async () => {
    const { session } = mockSession();
    const dupErr = { code: 11000, message: 'E11000 duplicate key error' };
    let attempts = 0;

    await expect(
      runInTransaction(
        async () => {
          attempts += 1;
          throw dupErr;
        },
        { retry: true },
      ),
    ).rejects.toEqual(dupErr);

    expect(attempts).toBe(1);
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });
});
