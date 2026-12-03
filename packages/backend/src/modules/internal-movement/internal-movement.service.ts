import type {
  MergeGrnInput,
  TransferOwnershipInput,
  Grn,
  InternalMovementRecord,
  RentPayment,
  SortGrnInput,
  SortGrnResult,
  RepackGrnInput,
  RepackGrnResult,
} from '@cold-storage/contracts';
import { InternalMovementModel } from '../../database/models/internal-movement.model.js';
import { mergeGrn } from './handlers/merge-grn.handler.js';
import { transferOwnership } from './handlers/transfer-ownership.handler.js';
import { executeSortGrn } from './handlers/sort-grn.handler.js';
import { executeRepackGrn } from './handlers/repack-grn.handler.js';

function sortMovementsDesc(
  a: { movementDate: Date | string; createdAt?: Date | string; _id?: unknown },
  b: { movementDate: Date | string; createdAt?: Date | string; _id?: unknown },
): number {
  const dayA = new Date(a.movementDate).toISOString().slice(0, 10);
  const dayB = new Date(b.movementDate).toISOString().slice(0, 10);
  const dayDiff = dayB.localeCompare(dayA);
  if (dayDiff !== 0) return dayDiff;
  const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  const timeDiff = timeB - timeA;
  if (timeDiff !== 0) return timeDiff;
  return String(b._id ?? '').localeCompare(String(a._id ?? ''));
}

export class InternalMovementService {
  public async sortGrn(
    facilityId: string,
    input: SortGrnInput,
    userId: string,
  ): Promise<SortGrnResult> {
    return executeSortGrn(facilityId, input, userId);
  }

  public async repackGrn(
    facilityId: string,
    input: RepackGrnInput,
    userId: string,
  ): Promise<RepackGrnResult> {
    return executeRepackGrn(facilityId, input, userId);
  }

  public async mergeGrn(
    facilityId: string,
    input: MergeGrnInput,
    userId: string,
  ): Promise<{ targetGrn: Grn; movement: InternalMovementRecord; payment?: RentPayment; payments?: RentPayment[] }> {
    return mergeGrn(facilityId, input, userId);
  }

  public async transferOwnership(
    facilityId: string,
    input: TransferOwnershipInput,
    userId: string,
  ): Promise<{ grn: Grn; movement: InternalMovementRecord; payment?: RentPayment }> {
    return transferOwnership(facilityId, input, userId);
  }

  public async getMovementsForFacility(facilityId: string): Promise<InternalMovementRecord[]> {
    const docs = await InternalMovementModel.find({ facilityId })
      .sort({ movementDate: -1, _id: -1 })
      .lean()
      .exec();
    docs.sort(sortMovementsDesc);
    return docs.map((d) => ({
      ...d,
      id: d.id,
      movementDate: new Date(d.movementDate),
      createdAt: new Date(d.createdAt),
    })) as InternalMovementRecord[];
  }

  public async getMovementsForGrn(facilityId: string, grnId: string): Promise<InternalMovementRecord[]> {
    const docs = await InternalMovementModel.find({
      facilityId,
      $or: [{ targetGrnId: grnId }, { sourceGrnIds: grnId }, { grnId }],
    })
      .sort({ movementDate: -1, _id: -1 })
      .lean()
      .exec();
    docs.sort(sortMovementsDesc);
    return docs.map((d) => ({
      ...d,
      id: d.id,
      movementDate: new Date(d.movementDate),
      createdAt: new Date(d.createdAt),
    })) as InternalMovementRecord[];
  }
}

export const internalMovementService = new InternalMovementService();
