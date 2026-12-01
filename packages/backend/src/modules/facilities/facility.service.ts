import { randomUUID } from 'node:crypto';
import {
  type CreateFacilityInput,
  type Facility,
  hasGlobalFacilityScope,
  type Role,
  type UpdateFacilityInput,
} from '@cold-storage/contracts';
import { CustomerModel } from '../../database/models/customer.model.js';
import { FacilityModel } from '../../database/models/facility.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { GroupModel } from '../../database/models/group.model.js';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import { RentPaymentModel } from '../../database/models/rent-payment.model.js';
import { UserModel } from '../../database/models/user.model.js';
import { auditService } from '../audit/audit.service.js';

/**
 * Facility is the tenancy and access-scope root. It owns no storage hierarchy: chambers are
 * free-text labels carried on each GRN, so there is no child structure to guard on deactivate.
 *
 * Records are maintained by SUPER_ADMIN only; reads are open to any role scoped to a facility.
 */
export class FacilityService {
  public async createFacility(input: CreateFacilityInput, actingUserId: string): Promise<Facility> {
    const code = input.code.trim().toUpperCase();
    const existing = await FacilityModel.findOne({ code }).lean().exec();
    if (existing) {
      throw new Error(`Facility with code '${code}' already exists`);
    }

    const id = `fac-${randomUUID()}`;
    const doc = await FacilityModel.create({
      id,
      code,
      name: input.name.trim(),
      address: input.address?.trim() || null,
      isActive: input.isActive ?? true,
    });

    await auditService.log({
      eventType: 'FACILITY_CREATED',
      severity: 'INFO',
      userId: actingUserId,
      facilityId: id,
      resource: 'facility',
      resourceId: id,
      details: { code, name: doc.name },
    });

    return this.toEntity(doc);
  }

  /**
   * Lists facilities visible to the caller.
   *
   * `includeInactive` defaults to false so a deactivated facility stops appearing in operational
   * selectors. The settings table passes true so an operator can still see and reactivate it.
   */
  public async listFacilities(
    userFacilityIds: string[],
    role: Role = 'READ_ONLY',
    includeInactive = false,
    globalScopeOverride?: boolean,
  ): Promise<Facility[]> {
    const isGlobal = globalScopeOverride ?? hasGlobalFacilityScope(role);
    const filter: Record<string, unknown> = isGlobal
      ? {}
      : { id: { $in: userFacilityIds } };
    if (!includeInactive) {
      filter.isActive = true;
    }
    const docs = await FacilityModel.find(filter).sort({ name: 1 }).lean().exec();
    return docs.map((d) => this.toEntity(d));
  }

  /**
   * Permanently removes a facility.
   *
   * This repository has no soft-delete mechanism; the only established removal pattern is a
   * hard delete of the record itself (see assets/asset.service.ts). A facility is the tenancy and
   * access-scope root, so it is refused while any operational record still references it. Those
   * records are financial and audit history and must never be cascaded away silently.
   */
  public async deleteFacility(id: string, actingUserId: string): Promise<boolean> {
    const existing = await FacilityModel.findOne({ id }).lean().exec();
    if (!existing) {
      return false;
    }

    const [grns, inventory, rentPayments, assignedUsers, groups, customers] = await Promise.all([
      GrnModel.countDocuments({ facilityId: id }).exec(),
      InventoryTransactionModel.countDocuments({ facilityId: id }).exec(),
      RentPaymentModel.countDocuments({ facilityId: id }).exec(),
      UserModel.countDocuments({ facilityIds: id }).exec(),
      GroupModel.countDocuments({ facilityId: id }).exec(),
      CustomerModel.countDocuments({ facilityIds: id }).exec(),
    ]);

    if (grns > 0 || inventory > 0 || rentPayments > 0) {
      throw new Error(
        `Facility cannot be deleted: it still has ${grns} inward receipts, ` +
          `${inventory} inventory transactions and ${rentPayments} rent payments. ` +
          'Deactivate it instead.',
      );
    }
    if (assignedUsers > 0 || groups > 0 || customers > 0) {
      throw new Error(
        `Facility cannot be deleted: ${assignedUsers} user(s), ${groups} group(s), and ${customers} customer(s) still reference it. ` +
          'Reassign or remove them first, or deactivate the facility instead.',
      );
    }

    await FacilityModel.deleteOne({ id }).exec();

    await auditService.log({
      eventType: 'FACILITY_DELETED',
      severity: 'INFO',
      userId: actingUserId,
      facilityId: null,
      resource: 'facility',
      resourceId: id,
      details: { code: existing.code, name: existing.name },
    });

    return true;
  }

  public async updateFacility(
    id: string,
    input: UpdateFacilityInput,
    actingUserId: string,
  ): Promise<Facility | null> {
    const existing = await FacilityModel.findOne({ id }).exec();
    if (!existing) {
      return null;
    }

    if (input.code && input.code.trim().toUpperCase() !== existing.code) {
      const code = input.code.trim().toUpperCase();
      const duplicate = await FacilityModel.findOne({ code, id: { $ne: id } }).lean().exec();
      if (duplicate) {
        throw new Error(`Facility with code '${code}' already exists`);
      }
      existing.code = code;
    }

    if (input.name) {
      existing.name = input.name.trim();
    }

    if (input.address !== undefined) {
      existing.address = input.address?.trim() || null;
    }

    if (input.isActive !== undefined) {
      existing.isActive = input.isActive;
    }

    await existing.save();

    await auditService.log({
      eventType: 'FACILITY_UPDATED',
      severity: 'INFO',
      userId: actingUserId,
      facilityId: id,
      resource: 'facility',
      resourceId: id,
      details: { changedFields: Object.keys(input) },
    });

    return this.toEntity(existing);
  }

  private toEntity(doc: {
    id: string;
    code: string;
    name: string;
    address?: string | null;
    isActive: boolean;
  }): Facility {
    return {
      id: doc.id,
      code: doc.code,
      name: doc.name,
      address: doc.address || undefined,
      isActive: doc.isActive,
    };
  }
}

export const facilityService = new FacilityService();