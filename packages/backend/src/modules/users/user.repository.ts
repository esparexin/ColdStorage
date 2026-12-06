import { randomUUID } from 'node:crypto';
import { RoleModel } from '../../database/models/role.model.js';
import { UserModel } from '../../database/models/user.model.js';
import { hashPassword } from '../../utils/crypto.js';
import type { JoinedRoleSummary } from '../roles/role.repository.js';
import type { UserEntity } from './user.entity.js';

export type GateStateRecord = Pick<
  UserEntity,
  'status' | 'mustChangePassword' | 'role' | 'roleId' | 'facilityIds' | 'tokenVersion'
>;

function sanitizeId(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[^a-zA-Z0-9_-]/g, '') : '';
}

const ROLE_LOOKUP_PROJECTION = { _id: 0, key: 1, permissions: 1, hasGlobalFacilityScope: 1 };

async function resolveJoinedRoleDoc(
  doc: { roleId?: string | null; _roleById?: JoinedRoleSummary[]; _roleByKey?: JoinedRoleSummary[] },
): Promise<JoinedRoleSummary | null> {
  if (doc.roleId) {
    if (doc._roleById?.[0]) return doc._roleById[0];
    // Preserve key-in-roleId fallback only if roleId looks like an uppercased role key (never for deleted 'rol-*' IDs).
    const trimmed = doc.roleId.trim();
    if (!trimmed.startsWith('rol-') && /^[A-Z0-9_]+$/i.test(trimmed)) {
      const byKey = await RoleModel.findOne({ key: { $eq: trimmed.toUpperCase() } })
        .select('key permissions hasGlobalFacilityScope').lean().exec();
      if (byKey) return byKey as unknown as JoinedRoleSummary;
    }
    return null;
  }
  return doc._roleByKey?.[0] ?? null;
}

export class UserRepository {
  /** Seeds initial admin only from explicit env creds; never overwrites existing. */
  public async bootstrapSuperAdminFromEnv(): Promise<UserEntity | null> {
    const username = process.env.BOOTSTRAP_ADMIN_USERNAME;
    const tempPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (!username || !tempPassword) return null;
    const existing = await this.findByUsername(username);
    if (existing) return existing;

    const id = `usr-admin-${randomUUID()}`;
    const passwordHash = await hashPassword(tempPassword);
    const now = new Date();
    const facilityIds = (process.env.BOOTSTRAP_ADMIN_FACILITY_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return this.createUser({
      id, fullName: process.env.BOOTSTRAP_ADMIN_FULLNAME || 'System Administrator',
      username: username.toLowerCase().trim(),
      employeeId: process.env.BOOTSTRAP_ADMIN_EMPID || 'ADMIN-001',
      mobile: process.env.BOOTSTRAP_ADMIN_MOBILE || '9999999999',
      email: process.env.BOOTSTRAP_ADMIN_EMAIL || `${username}@coldstorage.local`,
      role: 'SUPER_ADMIN', roleId: 'rol-system-super-admin', facilityIds,
      status: 'ACTIVE', passwordHash, mustChangePassword: true, lastLoginAt: null,
      failedAttempts: 0, lockoutUntil: null, passwordChangedAt: null, tokenVersion: 0,
      createdAt: now, updatedAt: now,
    });
  }

  public async resetForTesting(): Promise<void> {
    if (process.env.NODE_ENV !== 'test') throw new Error('resetForTesting can only be called in test environment');
    if (UserModel.db?.name === 'cold_storage') {
      throw new Error('FATAL SAFETY VIOLATION: Cannot reset live database "cold_storage" during test execution.');
    }
    await UserModel.deleteMany({}).exec();
  }

  public async createUser(user: UserEntity): Promise<UserEntity> {
    await UserModel.create({
      id: user.id, fullName: user.fullName, username: user.username.toLowerCase().trim(),
      employeeId: user.employeeId, mobile: user.mobile, email: user.email.toLowerCase().trim(),
      role: user.role, roleId: user.roleId ?? null, facilityIds: user.facilityIds,
      status: user.status, passwordHash: user.passwordHash, mustChangePassword: user.mustChangePassword,
      lastLoginAt: user.lastLoginAt, failedAttempts: user.failedAttempts ?? 0,
      lockoutUntil: user.lockoutUntil ?? null, passwordChangedAt: user.passwordChangedAt ?? null,
      tokenVersion: user.tokenVersion ?? 0,
    });
    return user;
  }

  public async findById(id: string): Promise<UserEntity | null> {
    const doc = await UserModel.findOne({ id: { $eq: sanitizeId(id) } }).select('+passwordHash').lean().exec();
    return doc ? (doc as unknown as UserEntity) : null;
  }

  public async findByUsername(username: string): Promise<UserEntity | null> {
    const normalized = typeof username === 'string' ? username.trim().toLowerCase() : '';
    const doc = await UserModel.findOne({ username: { $eq: normalized } }).select('+passwordHash').lean().exec();
    return doc ? (doc as unknown as UserEntity) : null;
  }

  public async findByEmail(email: string): Promise<UserEntity | null> {
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const doc = await UserModel.findOne({ email: { $eq: normalized } }).lean().exec();
    return doc ? (doc as unknown as UserEntity) : null;
  }

  /** DB-authoritative gate state for auth guards (status, password flag, role, scope, tokenVersion). */
  public async findGateStateById(id: string): Promise<GateStateRecord | null> {
    const doc = await UserModel.findOne({ id: { $eq: sanitizeId(id) } })
      .select('status mustChangePassword role roleId facilityIds tokenVersion').lean().exec();
    if (!doc) return null;
    const entity = doc as unknown as UserEntity;
    return {
      status: entity.status, mustChangePassword: entity.mustChangePassword ?? false,
      role: entity.role, roleId: (entity.roleId ?? null) as UserEntity['roleId'],
      facilityIds: entity.facilityIds ?? [], tokenVersion: entity.tokenVersion ?? 0,
    };
  }

  private async findWithRoleById(id: string, project: Record<string, 0 | 1>) {
    const roleColl = RoleModel.collection.name;
    const [doc] = await UserModel.aggregate([
      { $match: { id: { $eq: sanitizeId(id) } } },
      { $limit: 1 },
      { $project: project },
      { $lookup: { from: roleColl, localField: 'roleId', foreignField: 'id', pipeline: [{ $limit: 1 }, { $project: ROLE_LOOKUP_PROJECTION }], as: '_roleById' } },
      { $lookup: { from: roleColl, localField: 'role', foreignField: 'key', pipeline: [{ $limit: 1 }, { $project: ROLE_LOOKUP_PROJECTION }], as: '_roleByKey' } },
    ]).exec();
    if (!doc) return null;
    const roleDoc = await resolveJoinedRoleDoc(doc);
    const userFields = { ...doc } as Record<string, unknown>;
    delete userFields._roleById;
    delete userFields._roleByKey;
    return { userFields, roleDoc };
  }

  /** Single-query live auth gate + role permission resolution for request authentication. */
  public async findGateStateWithRoleById(id: string): Promise<{ gate: GateStateRecord; roleDoc: JoinedRoleSummary | null } | null> {
    const res = await this.findWithRoleById(id, {
      _id: 0, status: 1, mustChangePassword: 1, role: 1, roleId: 1, facilityIds: 1, tokenVersion: 1,
    });
    if (!res) return null;
    const u = res.userFields as Partial<UserEntity>;
    return {
      gate: {
        status: u.status!, mustChangePassword: u.mustChangePassword ?? false,
        role: u.role!, roleId: (u.roleId ?? null) as UserEntity['roleId'],
        facilityIds: u.facilityIds ?? [], tokenVersion: u.tokenVersion ?? 0,
      },
      roleDoc: res.roleDoc,
    };
  }

  /** Single-query auth user + role resolution (excluding passwordHash) for refresh & /me. */
  public async findAuthUserWithRoleById(id: string): Promise<{ user: UserEntity; roleDoc: JoinedRoleSummary | null } | null> {
    const res = await this.findWithRoleById(id, { _id: 0, passwordHash: 0 });
    if (!res) return null;
    return { user: res.userFields as unknown as UserEntity, roleDoc: res.roleDoc };
  }

  public async listUsers(
    page = 1,
    limit = 20,
    filter: Record<string, unknown> = {},
  ): Promise<{ items: UserEntity[]; total: number }> {
    const offset = (page - 1) * limit;
    const [docs, total] = await Promise.all([
      UserModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).lean().exec(),
      UserModel.countDocuments(filter).exec(),
    ]);
    return {
      items: docs as unknown as UserEntity[],
      total,
    };
  }

  /** Writes new hash; clears lockout; increments tokenVersion to invalidate old JWTs. */
  public async updatePassword(
    userId: string, newPasswordHash: string, mustChangePassword: boolean,
  ): Promise<UserEntity | null> {
    const doc = await UserModel.findOneAndUpdate(
      { id: { $eq: sanitizeId(userId) } },
      { $set: { passwordHash: newPasswordHash, mustChangePassword, failedAttempts: 0, lockoutUntil: null, passwordChangedAt: new Date(), updatedAt: new Date() }, $inc: { tokenVersion: 1 } },
      { new: true },
    ).select('+passwordHash').lean().exec();
    return doc ? (doc as unknown as UserEntity) : null;
  }

  /** Atomically bumps tokenVersion so existing access tokens fail gate validation immediately. */
  public async incrementTokenVersion(userId: string): Promise<void> {
    await UserModel.updateOne({ id: { $eq: sanitizeId(userId) } }, { $inc: { tokenVersion: 1 }, $set: { updatedAt: new Date() } }).exec();
  }

  public async updateLastLogin(userId: string): Promise<void> {
    await UserModel.updateOne({ id: { $eq: sanitizeId(userId) } }, { lastLoginAt: new Date(), failedAttempts: 0, lockoutUntil: null }).exec();
  }

  /** Increments consecutive failed logins and arms exponential lockout after threshold. */
  public async recordFailedLogin(userId: string): Promise<{ failedAttempts: number; lockoutUntil: Date | null }> {
    const doc = await UserModel.findOne({ id: { $eq: sanitizeId(userId) } }).select('failedAttempts lockoutUntil').lean().exec();
    const attempts = ((doc as unknown as { failedAttempts?: number } | null)?.failedAttempts ?? 0) + 1;
    let lockoutUntil: Date | null = null;
    // After 5 failures, lock with exponential backoff: 5m, 15m, 30m, 60m (capped).
    if (attempts >= 5) {
      const minutes = [5, 15, 30, 60][Math.min(attempts - 5, 3)] ?? 60;
      lockoutUntil = new Date(Date.now() + minutes * 60 * 1000);
    }
    await UserModel.updateOne({ id: { $eq: sanitizeId(userId) } }, { failedAttempts: attempts, lockoutUntil }).exec();
    return { failedAttempts: attempts, lockoutUntil };
  }

  /** Applies a whitelisted partial update owned by the caller. */
  public async updateFields(
    userId: string,
    fields: Partial<Pick<UserEntity, 'fullName' | 'mobile' | 'email' | 'role' | 'roleId' | 'facilityIds' | 'status'>>,
  ): Promise<UserEntity | null> {
    const doc = await UserModel.findOneAndUpdate(
      { id: { $eq: sanitizeId(userId) } }, { ...fields, updatedAt: new Date() }, { new: true, runValidators: true },
    ).lean().exec();
    return doc ? (doc as unknown as UserEntity) : null;
  }
}

export const userRepository = new UserRepository();
