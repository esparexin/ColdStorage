import request from 'supertest';
import type { Request, Response } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { AuditLogModel } from '../database/models/audit-log.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { RoleModel } from '../database/models/role.model.js';
import { SessionModel } from '../database/models/session.model.js';
import { UserModel } from '../database/models/user.model.js';
import { authService } from '../modules/auth/auth.service.js';
import { sessionRepository } from '../modules/auth/session.repository.js';
import { roleRepository } from '../modules/roles/role.repository.js';
import { roleService } from '../modules/roles/role.service.js';
import { userRepository } from '../modules/users/user.repository.js';
import { hashPassword } from '../utils/crypto.js';

describe('Auth, RBAC & Session Query Optimization + Security Parity', () => {
  const app = createApp();
  const PASSWORD = 'SecurePassword123!';

  beforeAll(async () => {
    await connectToDatabase();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(async () => {
    await userRepository.resetForTesting();
    await sessionRepository.resetForTesting();
    await roleRepository.resetForTesting();
    await FacilityModel.deleteMany({});
    await FacilityModel.create({ id: 'fac-1', name: 'Main Facility', code: 'MAIN', isActive: true });
    await FacilityModel.create({ id: 'fac-2', name: 'Other Facility', code: 'OTHR', isActive: true });
    await roleService.seedSystemRoles();

    await userRepository.createUser({
      id: 'user-admin',
      fullName: 'Active Admin',
      username: 'active.admin',
      employeeId: 'EMP-001',
      mobile: '9876543210',
      email: 'admin@coldstorage.local',
      role: 'SUPER_ADMIN',
      roleId: null,
      facilityIds: ['fac-1'],
      status: 'ACTIVE',
      passwordHash: await hashPassword(PASSWORD),
      mustChangePassword: false,
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  async function loginAs(username: string): Promise<{ token: string; cookie: string }> {
    const res = await request(app).post('/api/auth/login').send({ username, password: PASSWORD });
    expect(res.status).toBe(200);
    const setCookie = res.headers['set-cookie']?.[0] ?? '';
    return { token: res.body.token as string, cookie: setCookie.split(';')[0] };
  }

  it('resolves authenticate() in 1 DB aggregation without extra Role or User queries', async () => {
    const { token } = await loginAs('active.admin');
    const aggSpy = vi.spyOn(UserModel, 'aggregate');
    const userFindSpy = vi.spyOn(UserModel, 'findOne');
    const roleFindSpy = vi.spyOn(RoleModel, 'find');
    const roleFindOneSpy = vi.spyOn(RoleModel, 'findOne');

    const next = vi.fn();
    const fakeReq = { headers: { authorization: `Bearer ${token}` } } as unknown as Request;
    const fakeRes = { status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response;
    await authenticate(fakeReq, fakeRes, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(aggSpy).toHaveBeenCalledTimes(1);
    expect(userFindSpy).not.toHaveBeenCalled();
    expect(roleFindSpy).not.toHaveBeenCalled();
    expect(roleFindOneSpy).not.toHaveBeenCalled();
    expect(fakeReq.user?.permissions?.length ?? 0).toBeGreaterThan(0);

    aggSpy.mockClear();
    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(meRes.status).toBe(200);
    // 1 aggregate in authenticate() + 1 aggregate in authService.getMe() (0 extra role queries)
    expect(aggSpy).toHaveBeenCalledTimes(2);
    expect(roleFindSpy).not.toHaveBeenCalled();
    expect(roleFindOneSpy).not.toHaveBeenCalled();
  });

  it('resolves resolvePermissionsForUser in 1 Role query and preserves ID-first then key-second precedence', async () => {
    await roleRepository.createRole({
      id: 'CONFLICT_TOKEN', key: 'BY_ID_FIRST', displayName: 'ID First', description: '',
      permissions: ['dashboard:view'], hasGlobalFacilityScope: false, isSystem: false, createdBy: 'system',
    });
    await roleRepository.createRole({
      id: 'rol-second', key: 'CONFLICT_TOKEN', displayName: 'Shadowed Key', description: '',
      permissions: ['facility:view', 'settings:manage'], hasGlobalFacilityScope: true, isSystem: false, createdBy: 'system',
    });
    await roleRepository.createRole({
      id: 'rol-third', key: 'KEY_ONLY_CUSTOM', displayName: 'Key Second', description: '',
      permissions: ['facility:view', 'dashboard:view'], hasGlobalFacilityScope: true, isSystem: false, createdBy: 'system',
    });

    const roleFindSpy = vi.spyOn(RoleModel, 'find');
    const roleFindOneSpy = vi.spyOn(RoleModel, 'findOne');

    const idMatched = await roleService.resolvePermissionsForUser({ role: 'OPERATOR', roleId: 'CONFLICT_TOKEN' });
    expect(roleFindSpy).toHaveBeenCalledTimes(1);
    expect(roleFindOneSpy).not.toHaveBeenCalled();
    expect(idMatched.permissions).toEqual(['dashboard:view']);

    const keyMatched = await roleService.resolvePermissionsForUser({ role: 'KEY_ONLY_CUSTOM' as never, roleId: null });
    expect(keyMatched.permissions).toEqual(['facility:view', 'dashboard:view']);
    expect(keyMatched.hasGlobalScope).toBe(true);
  });

  it('reduces getMe to 1 DB op and refresh to 2 DB ops while preserving rotation and reuse detection', async () => {
    const { cookie } = await loginAs('active.admin');

    const aggSpy = vi.spyOn(UserModel, 'aggregate');
    const roleFindSpy = vi.spyOn(RoleModel, 'find');
    const roleFindOneSpy = vi.spyOn(RoleModel, 'findOne');
    const sessionRotateSpy = vi.spyOn(SessionModel, 'findOneAndUpdate');

    const me = await authService.getMe('user-admin');
    expect(me.username).toBe('active.admin');
    expect(aggSpy).toHaveBeenCalledTimes(1);
    expect(roleFindSpy).not.toHaveBeenCalled();
    expect(roleFindOneSpy).not.toHaveBeenCalled();

    aggSpy.mockClear();
    const refreshRes = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.token).toBeTruthy();
    expect(sessionRotateSpy).toHaveBeenCalledTimes(1);
    expect(aggSpy).toHaveBeenCalledTimes(1);
    expect(roleFindSpy).not.toHaveBeenCalled();
    expect(roleFindOneSpy).not.toHaveBeenCalled();

    // Old rotated refresh token must be rejected cleanly on reuse
    const reuseRes = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(reuseRes.status).toBe(401);
  });

  it('performs atomic logout in 1 DB op and skips AUTH_LOGOUT audit on already-expired sessions', async () => {
    const { cookie } = await loginAs('active.admin');
    const findOneSpy = vi.spyOn(SessionModel, 'findOne');
    const updateOneSpy = vi.spyOn(SessionModel, 'updateOne');
    const findAndUpdateSpy = vi.spyOn(SessionModel, 'findOneAndUpdate');
    const baselineLogouts = await AuditLogModel.countDocuments({ eventType: 'AUTH_LOGOUT' }).exec();

    const activeLogout = await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect(activeLogout.status).toBe(200);
    expect(findAndUpdateSpy).toHaveBeenCalledTimes(1);
    expect(findOneSpy).not.toHaveBeenCalled();
    expect(updateOneSpy).not.toHaveBeenCalled();
    expect(await AuditLogModel.countDocuments({ eventType: 'AUTH_LOGOUT' }).exec()).toBe(baselineLogouts + 1);

    const expiredToken = 'expired-opaque-refresh-token';
    await sessionRepository.createSession('user-admin', expiredToken, -1);
    findAndUpdateSpy.mockClear();
    await authService.logout(expiredToken);
    expect(findAndUpdateSpy).toHaveBeenCalledTimes(1);
    expect(await AuditLogModel.countDocuments({ eventType: 'AUTH_LOGOUT' }).exec()).toBe(baselineLogouts + 1);
  });

  it('eliminates countDocuments in createSession while still capping concurrent sessions at 5', async () => {
    const countSpy = vi.spyOn(SessionModel, 'countDocuments');
    for (let i = 0; i < 6; i++) {
      await sessionRepository.createSession('user-admin', `tok-${i}`, 7);
    }
    expect(countSpy).not.toHaveBeenCalled();
    countSpy.mockRestore();

    const activeCount = await SessionModel.countDocuments({ userId: 'user-admin', revokedAt: null }).exec();
    expect(activeCount).toBe(5);
  });

  it('enforces live DB authorization: role edits, deleted custom roles, disabled user, tokenVersion, mustChangePassword, facility scope', async () => {
    const customRole = await roleService.createRole(
      { key: 'FINANCE_CLERK', displayName: 'Finance Clerk', description: 'Limited clerk', permissions: ['dashboard:view', 'facility:view'], hasGlobalFacilityScope: false },
      'user-admin',
    );
    await userRepository.createUser({
      id: 'user-clerk', fullName: 'Clerk One', username: 'clerk.one', employeeId: 'EMP-002',
      mobile: '9876543211', email: 'clerk@coldstorage.local', role: 'OPERATOR', roleId: customRole.id,
      facilityIds: ['fac-1'], status: 'ACTIVE', passwordHash: await hashPassword(PASSWORD),
      mustChangePassword: false, lastLoginAt: null, createdAt: new Date(), updatedAt: new Date(),
    });

    const { token } = await loginAs('clerk.one');
    expect((await request(app).get('/api/facilities').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    expect((await request(app).get('/api/facilities/fac-2/dashboard/summary').set('Authorization', `Bearer ${token}`)).status).toBe(403);

    // Permission revocation on custom role takes effect immediately without re-login
    await roleService.updateRole(customRole.id, { permissions: ['dashboard:view'] }, 'user-admin');
    expect((await request(app).get('/api/facilities').set('Authorization', `Bearer ${token}`)).status).toBe(403);

    // Deleting custom role fails closed (no fallback to legacy user.role OPERATOR)
    await roleRepository.deleteById(customRole.id);
    expect((await request(app).get('/api/facilities/fac-1/dashboard/summary').set('Authorization', `Bearer ${token}`)).status).toBe(403);

    // mustChangePassword gate and tokenVersion/disabled user enforcement
    await UserModel.updateOne({ id: 'user-clerk' }, { $set: { roleId: null, mustChangePassword: true } }).exec();
    const pwGateRes = await request(app).get('/api/settings').set('Authorization', `Bearer ${token}`);
    expect(pwGateRes.status).toBe(403);

    await UserModel.updateOne({ id: 'user-clerk' }, { $set: { mustChangePassword: false, status: 'DISABLED' } }).exec();
    expect((await request(app).get('/api/settings').set('Authorization', `Bearer ${token}`)).status).toBe(403);

    await userRepository.updateFields('user-clerk', { status: 'ACTIVE' });
    await authService.logoutAll('user-clerk');
    expect((await request(app).get('/api/settings').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  it('deduplicates authenticate() across overlapping /api routers on a single request', async () => {
    const { token } = await loginAs('active.admin');
    const aggSpy = vi.spyOn(UserModel, 'aggregate');
    const res = await request(app).get('/api/facilities/fac-1/groups').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(aggSpy).toHaveBeenCalledTimes(1);
  });
});
