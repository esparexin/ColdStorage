import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connectToDatabase, resolveAutoIndexOptions } from '../database/connection.js';
import { findMissingGrnUniqueIndexes, findRedundantDeclaredIndexes, inspectDatabaseIndexesReadOnly, REQUIRED_DELIVERY_COMPOUND_INDEX_KEYS, verifyIndexDeclarations } from '../database/indexes.js';
import { AuditLogModel } from '../database/models/audit-log.model.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { RentExtensionModel } from '../database/models/rent-extension.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { RoleModel } from '../database/models/role.model.js';
import { SessionModel } from '../database/models/session.model.js';
import { UserModel } from '../database/models/user.model.js';
import { roleService } from '../modules/roles/role.service.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

interface ExplainMetrics {
  label: string;
  nReturned: number;
  docsExamined: number;
  keysExamined: number;
  ms: number;
  indexes: string[];
  hasSort: boolean;
  hasCollscan: boolean;
}

function parseExplain(label: string, exp: Record<string, unknown>): ExplainMetrics {
  const stages = exp.stages as Array<Record<string, unknown>> | undefined;
  const cursorExec = (stages?.[0]?.$cursor as Record<string, unknown> | undefined)?.executionStats as Record<string, unknown> | undefined;
  const exec = (exp.executionStats as Record<string, unknown>) ?? cursorExec ?? {};
  const win = JSON.stringify((exp.queryPlanner as Record<string, unknown>)?.winningPlan ?? stages?.[0] ?? {});
  return {
    label,
    nReturned: Number(exec.nReturned ?? 0),
    docsExamined: Number(exec.totalDocsExamined ?? 0),
    keysExamined: Number(exec.totalKeysExamined ?? 0),
    ms: Number(exec.executionTimeMillis ?? 0),
    indexes: [...win.matchAll(/"indexName":"([^"]+)"/g)].map((m) => m[1]),
    hasSort: /"stage":"SORT"/.test(win),
    hasCollscan: /"stage":"COLLSCAN"/.test(win),
  };
}

describe('PERF-06 — Centralized Index Optimization & Performance Regression Guards', () => {
  let f1 = '';
  let sampleGrns: string[] = [];

  beforeAll(async () => {
    await connectToTestDatabase();
    await Promise.all([
      UserModel.syncIndexes(), RoleModel.syncIndexes(), SessionModel.syncIndexes(), GrnModel.syncIndexes(),
      DeliveryChallanModel.syncIndexes(), InventoryTransactionModel.syncIndexes(),
      RentPaymentModel.syncIndexes(), RentExtensionModel.syncIndexes(),
    ]);
    await resetStockCollections();
    await SessionModel.deleteMany({ userId: 'usr-idx' });
    await UserModel.deleteMany({ id: 'usr-idx' });
    await roleService.seedSystemRoles();
    const operatorRole = await RoleModel.findOne({ key: 'OPERATOR' }).lean();
    expect(operatorRole?.id).toBeTruthy();
    await CommodityModel.findOneAndUpdate({ id: 'cmd-idx' }, { $set: { name: 'Potato Idx', normalizedName: 'potato idx', isActive: true } }, { upsert: true });

    f1 = await seedFacility({ name: 'Idx Fac 1' });
    const f2 = await seedFacility({ name: 'Idx Fac 2' });
    const c1 = await seedCustomer({ facilityId: f1, name: 'Idx Cust 1' });
    const c2 = await seedCustomer({ facilityId: f2, name: 'Idx Cust 2' });

    await UserModel.create({
      id: 'usr-idx', fullName: 'Idx User', username: 'idx.user', employeeId: 'E-IDX', mobile: '9999999998',
      email: 'idx@test.local', role: 'OPERATOR', roleId: operatorRole!.id, facilityIds: [f1], passwordHash: 'h', status: 'ACTIVE',
    });
    await SessionModel.insertMany(Array.from({ length: 20 }, (_, i) => ({
      id: `ses-idx-${i}`, userId: 'usr-idx', refreshTokenHash: `h-idx-${i}`, revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000), absoluteExpiresAt: new Date(Date.now() + 86400000),
      createdAt: new Date(Date.now() - i * 1000),
    })));

    const challans: Array<Record<string, unknown>> = [];
    const txs: Array<Record<string, unknown>> = [];
    const pays: Array<Record<string, unknown>> = [];
    const exts: Array<Record<string, unknown>> = [];
    const f1GrnIds: string[] = [];

    for (let i = 0; i < 120; i++) {
      const fac = i < 80 ? f1 : f2;
      const cust = i < 80 ? c1 : c2;
      const gid = await seedGrn({
        facilityId: fac, customerId: cust, commodityId: 'cmd-idx', chamber: `CH-${i % 4}`,
        bags: 50, rentType: i % 2 === 0 ? 'Monthly' : 'Seasonal', grnNumber: `GIDX-${String(i).padStart(4, '0')}`,
        date: new Date(Date.UTC(2026, 0, 1 + (i % 60))),
      });
      if (i < 80) f1GrnIds.push(gid);
      const patch: Record<string, unknown> = {};
      if (i % 3 === 0) {
        Object.assign(patch, { isBondForLoan: true, bondNumber: `BIDX-${i}`, loanStatus: i % 6 === 0 ? 'TAKEN' : 'NOT_TAKEN' });
      }
      if (i % 10 === 0 && i < 20) {
        Object.assign(patch, { mergedIntoGrnId: f1GrnIds[0], mergedIntoGrnNumber: 'GIDX-0000' });
      }
      if (Object.keys(patch).length > 0) {
        await GrnModel.updateOne({ id: gid }, { $set: patch }).exec();
      }
      challans.push({
        id: `del-idx-${i}`, facilityId: fac, grnId: gid, grnNumber: `GIDX-${String(i).padStart(4, '0')}`,
        challanNumber: `DCIDX-${i}`, customerId: cust, customerName: 'Idx Cust', commodityId: 'cmd-idx', commodityName: 'Potato Idx',
        chamber: 'CH-0', status: i % 5 === 0 ? 'REVERSED' : 'ISSUED', billScope: 'OUTWARD', smallBags: 5, bigBags: 0, rentCharge: 100,
        issuedBy: 'usr-idx', date: new Date(Date.UTC(2026, 2, 1 + (i % 30))), createdAt: new Date(Date.UTC(2026, 2, 1 + i)),
      });
      txs.push({
        id: `tx-idx-${i}`, facilityId: fac, grnId: gid, grnNumber: `GIDX-${String(i).padStart(4, '0')}`,
        commodityId: 'cmd-idx', chamber: 'CH-0', transactionType: 'OUTWARD_DELIVERY', referenceType: 'DELIVERY',
        referenceId: `del-idx-${i}`, smallQuantity: 5, bigQuantity: 0, balanceBefore: 50, balanceAfter: 45,
        createdBy: 'usr-idx', createdAt: new Date(Date.UTC(2026, 2, 1 + i)),
      });
      pays.push({
        id: `rp-idx-${i}`, facilityId: fac, grnId: gid, grnNumber: `GIDX-${String(i).padStart(4, '0')}`,
        receiptNumber: `RRIDX-${i}`, amountPaid: 50, paymentMode: 'Cash', paymentDate: new Date(Date.UTC(2026, 2, 1 + i)), createdBy: 'usr-idx',
      });
      if (i % 2 === 0) {
        exts.push({
          id: `re-idx-${i}`, facilityId: fac, grnId: gid, grnNumber: `GIDX-${String(i).padStart(4, '0')}`,
          seasonYear: 2026, period: 'SEASON', snapshotDate: new Date('2026-03-01'), snapshotBags: 45,
          bagRate: 10, calculatedAmount: 450, finalAmount: 450, finalizedBy: 'usr-idx', finalizedAt: new Date(),
        });
      }
    }
    sampleGrns = f1GrnIds.slice(0, 20);
    await Promise.all([
      DeliveryChallanModel.insertMany(challans), InventoryTransactionModel.insertMany(txs),
      RentPaymentModel.insertMany(pays), RentExtensionModel.insertMany(exts),
    ]);
    await mongoose.connection.db?.command({ planCacheClear: DeliveryChallanModel.collection.collectionName });
  });

  afterAll(disconnectTestDatabase);

  it('declares zero redundant prefix compound indexes and preserves required constraints', async () => {
    expect(findRedundantDeclaredIndexes()).toEqual([]);
    const reports = verifyIndexDeclarations();
    expect(reports.every((r) => r.isCompliant)).toBe(true);
    const deliveryReport = reports.find((r) => r.modelName === 'DeliveryChallan');
    expect(deliveryReport?.compoundIndexes).toEqual(expect.arrayContaining(REQUIRED_DELIVERY_COMPOUND_INDEX_KEYS));
    const live = await inspectDatabaseIndexesReadOnly(mongoose.connection);
    expect(findMissingGrnUniqueIndexes(live['GRN'])).toEqual([]);
  });

  it('uses optimal IXSCAN execution plans without COLLSCAN or unbounded SORT across PERF-01..PERF-06 paths', async () => {
    const raw = await Promise.all([
      UserModel.collection.aggregate([{ $match: { id: 'usr-idx' } }, { $limit: 1 }, { $lookup: { from: 'roles', localField: 'roleId', foreignField: 'id', pipeline: [{ $limit: 1 }], as: '_r' } }]).explain('executionStats'),
      SessionModel.collection.find({ userId: 'usr-idx', revokedAt: null }).sort({ createdAt: -1, _id: -1 }).skip(5).explain('executionStats'),
      SessionModel.collection.find({ refreshTokenHash: 'h-idx-3', revokedAt: null, expiresAt: { $gt: new Date() } }).explain('executionStats'),
      GrnModel.collection.find({ facilityId: f1 }).sort({ date: -1, createdAt: -1, id: -1 }).limit(20).explain('executionStats'),
      GrnModel.collection.find({ facilityId: f1, status: 'OPEN' }).sort({ date: -1, createdAt: -1, id: -1 }).limit(20).explain('executionStats'),
      GrnModel.collection.find({ facilityId: f1, isBondForLoan: true }).sort({ date: -1, createdAt: -1, id: -1 }).limit(20).explain('executionStats'),
      GrnModel.collection.find({ facilityId: f1, $or: [{ mergedIntoGrnId: { $in: sampleGrns } }, { mergedIntoGrnNumber: { $in: ['GIDX-0000'] } }] }).explain('executionStats'),
      DeliveryChallanModel.collection.find({ facilityId: f1, status: 'ISSUED' }).sort({ date: -1, createdAt: -1 }).limit(20).explain('executionStats'),
      DeliveryChallanModel.collection.find({ facilityId: f1, billScope: 'OUTWARD' }).sort({ date: -1, createdAt: -1 }).limit(20).explain('executionStats'),
      DeliveryChallanModel.collection.find({ facilityId: f1, status: 'ISSUED' }).sort({ date: 1, createdAt: 1 }).explain('executionStats'),
      DeliveryChallanModel.collection.find({ facilityId: f1, status: 'ISSUED', grnId: { $in: sampleGrns } }).sort({ date: 1, createdAt: 1 }).explain('executionStats'),
      InventoryTransactionModel.collection.find({ facilityId: f1, grnId: sampleGrns[0] }).sort({ createdAt: 1 }).explain('executionStats'),
      InventoryTransactionModel.collection.find({ facilityId: f1, transactionType: 'OUTWARD_DELIVERY' }).sort({ createdAt: -1 }).limit(10).explain('executionStats'),
      RentPaymentModel.collection.find({ facilityId: f1, grnId: sampleGrns[0] }).sort({ paymentDate: -1, _id: -1 }).explain('executionStats'),
      RentExtensionModel.collection.find({ facilityId: f1, grnId: sampleGrns[0] }).sort({ seasonYear: 1, period: 1 }).explain('executionStats'),
      CustomerModel.collection.find({ facilityIds: f1 }).sort({ name: 1 }).explain('executionStats'),
      InternalMovementModel.collection.find({ facilityId: f1 }).sort({ movementDate: -1, _id: -1 }).explain('executionStats'),
      AuditLogModel.collection.find({ facilityId: f1, eventType: 'GRN_CREATED' }).sort({ timestamp: -1 }).explain('executionStats'),
    ]);

    const labels = [
      'Auth $lookup', 'Session eviction', 'Session rotate', 'GRN default page',
      'GRN OPEN page', 'Bonds page', 'Stock mergeIn $or', 'Deliveries page', 'Delivery billScope active',
      'Rent challans facility', 'Rent challans scoped', 'Ledger single-GRN history',
      'Dashboard recent outward', 'RentPayment single-GRN', 'RentExtension by GRN',
      'Customer facility sorted', 'InternalMovement facility sorted', 'AuditLog facility event sorted',
    ];
    const plans = raw.map((e, i) => parseExplain(labels[i], e as unknown as Record<string, unknown>));

    for (const p of plans) expect(p.hasCollscan, p.label).toBe(false);
    // Bounded single-key & paginated queries must avoid blocking SORT stages
    for (const p of plans.filter((x) => !['Stock mergeIn $or', 'Rent challans scoped'].includes(x.label))) {
      expect(p.hasSort, p.label).toBe(false);
    }
    expect(plans.find((p) => p.label === 'GRN default page')?.docsExamined).toBe(20);
    expect(plans.find((p) => p.label === 'GRN OPEN page')?.docsExamined).toBe(20);
    expect(plans.find((p) => p.label === 'Bonds page')?.docsExamined).toBe(20);
    expect(plans.find((p) => p.label === 'Deliveries page')?.docsExamined).toBe(20);
    const scopePlan = plans.find((p) => p.label === 'Delivery billScope active');
    expect(scopePlan?.docsExamined).toBe(20);
    expect(scopePlan?.indexes).toContain('facilityId_1_billScope_1_date_-1_createdAt_-1');
    expect(plans.find((p) => p.label === 'Stock mergeIn $or')?.docsExamined).toBeLessThanOrEqual(5);
    expect(plans.find((p) => p.label === 'Rent challans scoped')?.docsExamined).toBe(16);
  });

  it('disables autoIndex/autoCreate in production while preserving test, development, and unset defaults', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      expect(resolveAutoIndexOptions('production')).toEqual({ autoIndex: false, autoCreate: false });
      expect(resolveAutoIndexOptions('test')).toEqual({ autoIndex: true, autoCreate: true });
      expect(resolveAutoIndexOptions('development')).toEqual({ autoIndex: true, autoCreate: true });
      expect(resolveAutoIndexOptions(undefined)).toEqual({ autoIndex: true, autoCreate: true });

      delete process.env.NODE_ENV;
      expect(resolveAutoIndexOptions()).toEqual({ autoIndex: true, autoCreate: true });

      process.env.NODE_ENV = 'production';
      expect(resolveAutoIndexOptions()).toEqual({ autoIndex: false, autoCreate: false });
      vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(0);
      const connectSpy = vi.spyOn(mongoose, 'connect').mockResolvedValue(mongoose as never);
      await connectToDatabase('mongodb://127.0.0.1:27017/cold_storage?tls=true');
      expect(connectSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ autoIndex: false, autoCreate: false, bufferCommands: false }),
      );
    } finally {
      vi.restoreAllMocks();
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });
});
