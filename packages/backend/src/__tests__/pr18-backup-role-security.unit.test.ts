import { describe, expect, it } from 'vitest';
import { AuditLogModel } from '../database/models/audit-log.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { hydrateBypassedSchemaDates } from '../modules/backup/backup-restore.service.js';
import { RoleService } from '../modules/roles/role.service.js';

describe('PR18 backup & custom-role fail-closed invariants', () => {
  it('hydrates ISO date strings on AuditLog schema Date paths into real Dates', () => {
    const hydrated = hydrateBypassedSchemaDates(AuditLogModel.schema, {
      id: 'aud-1',
      timestamp: '2026-12-01T10:15:30.000Z',
      createdAt: '2026-12-01T10:15:31.000Z',
      eventType: 'GRN_CREATED',
      username: 'tester',
    });

    expect(hydrated['timestamp']).toBeInstanceOf(Date);
    expect((hydrated['timestamp'] as Date).toISOString()).toBe('2026-12-01T10:15:30.000Z');
    expect(hydrated['createdAt']).toBeInstanceOf(Date);
    expect(hydrated['username']).toBe('tester');
  });

  it('hydrates RentPayment Date paths and leaves invalid date strings untouched', () => {
    const hydrated = hydrateBypassedSchemaDates(RentPaymentModel.schema, {
      id: 'pay-1',
      paymentDate: '2026-11-20T00:00:00.000Z',
      createdAt: 'not-a-valid-date',
      receiptNumber: 'RRCPT-2026-27-0001',
    });

    expect(hydrated['paymentDate']).toBeInstanceOf(Date);
    expect(hydrated['createdAt']).toBe('not-a-valid-date');
    expect(hydrated['receiptNumber']).toBe('RRCPT-2026-27-0001');
  });

  it('fails closed when a custom roleId does not exist instead of falling back to static OPERATOR permissions', async () => {
    const emptyRepo = {
      findById: async () => null,
      findByKey: async () => null,
    } as never;
    const service = new RoleService(emptyRepo);

    const customMissing = await service.resolvePermissionsForUser({
      role: 'OPERATOR',
      roleId: 'rol-custom-deleted',
    });
    expect(customMissing.permissions).toEqual([]);
    expect(customMissing.hasGlobalScope).toBe(false);

    const systemFallback = await service.resolvePermissionsForUser({
      role: 'OPERATOR',
      roleId: 'rol-system-operator',
    });
    expect(systemFallback.permissions.length).toBeGreaterThan(0);
  });
});
