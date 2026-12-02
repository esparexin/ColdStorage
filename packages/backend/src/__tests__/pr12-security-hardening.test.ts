import { createHmac } from 'node:crypto';
import { permissionsForRole } from '@cold-storage/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { RoleModel } from '../database/models/role.model.js';
import { clearRateLimiterStore, MemoryRateLimitStore, setDefaultRateLimitStore } from '../middleware/rate-limiter.middleware.js';
import { sessionRepository } from '../modules/auth/session.repository.js';
import { exportStockSummary } from '../modules/import-export/handlers/stock-summary-export.handler.js';
import { RoleService } from '../modules/roles/role.service.js';
import { userRepository } from '../modules/users/user.repository.js';
import { hashPassword, JWT_AUDIENCE, JWT_ISSUER, verifyAccessToken } from '../utils/crypto.js';

function signRawJwt(payload: Record<string, unknown>, secret: string): string {
  const b64 = (v: unknown) =>
    Buffer.from(JSON.stringify(v)).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64(payload);
  const sig = createHmac('sha256', secret)
    .update(`${head}.${body}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${head}.${body}.${sig}`;
}

async function seedCustomUser(opts: {
  id: string;
  username: string;
  password: string;
  role: 'SUPER_ADMIN' | 'ADMIN' | 'OPERATOR' | 'READ_ONLY';
  roleId?: string | null;
  facilityIds: string[];
  status?: 'ACTIVE' | 'DISABLED';
}): Promise<void> {
  await userRepository.createUser({
    id: opts.id,
    fullName: opts.username,
    username: opts.username,
    employeeId: `EMP-${opts.id.slice(-6)}`,
    mobile: '9876543210',
    email: `${opts.username}@coldstorage.local`,
    role: opts.role,
    roleId: opts.roleId ?? null,
    facilityIds: opts.facilityIds,
    status: opts.status ?? 'ACTIVE',
    passwordHash: await hashPassword(opts.password),
    mustChangePassword: false,
    lastLoginAt: null,
    tokenVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

describe('PR 1.2 Security Hardening Regression Suite (SEC-01 .. SEC-07)', () => {
  const app = createApp();
  const PASS = 'SecurityPass123!';

  beforeAll(async () => {
    await connectToDatabase();
  });

  afterAll(async () => {
    clearRateLimiterStore();
    await RoleModel.deleteMany({ id: /^rol-sec12-/ }).exec();
    await disconnectDatabase();
  });

  beforeEach(async () => {
    setDefaultRateLimitStore(new MemoryRateLimitStore());
    await userRepository.resetForTesting();
    await sessionRepository.resetForTesting();
    await RoleModel.deleteMany({ id: /^rol-sec12-/ }).exec();
  });

  it('SEC-01 & SEC-07: scopes GET /api/users strictly by facility & privilege subset and returns 403 on escalation', async () => {
    await RoleModel.create({
      id: 'rol-sec12-user-mgr',
      key: 'SCOPED_USER_MGR',
      displayName: 'Scoped User Manager',
      description: 'Facility-scoped user manager',
      permissions: [...permissionsForRole('READ_ONLY'), 'user:manage'],
      hasGlobalFacilityScope: false,
      isSystem: false,
    });
    await Promise.all([
      seedCustomUser({ id: 'usr-sec12-mgr', username: 'sec12.mgr', password: PASS, role: 'OPERATOR', roleId: 'rol-sec12-user-mgr', facilityIds: ['fac-a'] }),
      seedCustomUser({ id: 'usr-sec12-super', username: 'sec12.super', password: PASS, role: 'SUPER_ADMIN', facilityIds: [] }),
      seedCustomUser({ id: 'usr-sec12-admin', username: 'sec12.admin', password: PASS, role: 'ADMIN', facilityIds: ['fac-a'] }),
      seedCustomUser({ id: 'usr-sec12-multi', username: 'sec12.multi', password: PASS, role: 'READ_ONLY', facilityIds: ['fac-a', 'fac-b'] }),
      seedCustomUser({ id: 'usr-sec12-other', username: 'sec12.other', password: PASS, role: 'READ_ONLY', facilityIds: ['fac-b'] }),
      seedCustomUser({ id: 'usr-sec12-peer', username: 'sec12.peer', password: PASS, role: 'READ_ONLY', facilityIds: ['fac-a'] }),
    ]);

    const loginRes = await request(app).post('/api/auth/login').send({ username: 'sec12.mgr', password: PASS });
    expect(loginRes.status).toBe(200);
    const mgrToken = loginRes.body.token as string;

    const listRes = await request(app).get('/api/users').set('Authorization', `Bearer ${mgrToken}`);
    expect(listRes.status).toBe(200);
    const usernames = (listRes.body.items as Array<{ username: string }>).map((u) => u.username);
    expect(usernames).toContain('sec12.peer');
    expect(usernames).not.toContain('sec12.super');
    expect(usernames).not.toContain('sec12.admin');
    expect(usernames).not.toContain('sec12.multi');
    expect(usernames).not.toContain('sec12.other');

    const adminReset = await request(app)
      .post('/api/users/usr-sec12-admin/reset-password')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ temporaryPassword: 'EscalatedTemp123!' });
    expect(adminReset.status).toBe(403);

    const adminPatch = await request(app)
      .patch('/api/users/usr-sec12-admin')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ fullName: 'Hijacked Admin' });
    expect(adminPatch.status).toBe(403);

    const multiPatch = await request(app)
      .patch('/api/users/usr-sec12-multi')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ fullName: 'Hijacked Multi' });
    expect(multiPatch.status).toBe(403);

    const peerPatch = await request(app)
      .patch('/api/users/usr-sec12-peer')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ fullName: 'Updated Peer' });
    expect(peerPatch.status).toBe(200);
  });

  it('SEC-02: revokes access tokens immediately on admin reset-password and logout-all via tokenVersion', async () => {
    await Promise.all([
      seedCustomUser({ id: 'usr-sec12-sadmin', username: 'sec12.sa', password: PASS, role: 'SUPER_ADMIN', facilityIds: [] }),
      seedCustomUser({ id: 'usr-sec12-op', username: 'sec12.op', password: PASS, role: 'OPERATOR', facilityIds: ['fac-a'] }),
    ]);

    const saLogin = await request(app).post('/api/auth/login').send({ username: 'sec12.sa', password: PASS });
    const opLogin1 = await request(app).post('/api/auth/login').send({ username: 'sec12.op', password: PASS });
    const oldOpToken = opLogin1.body.token as string;

    const resetRes = await request(app)
      .post('/api/users/usr-sec12-op/reset-password')
      .set('Authorization', `Bearer ${saLogin.body.token as string}`)
      .send({ temporaryPassword: 'ResetTempPass999!' });
    expect(resetRes.status).toBe(200);

    const meOld = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${oldOpToken}`);
    expect(meOld.status).toBe(401);

    const opLogin2 = await request(app).post('/api/auth/login').send({ username: 'sec12.op', password: 'ResetTempPass999!' });
    const opToken2 = opLogin2.body.token as string;
    const logoutAllRes = await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${opToken2}`);
    expect(logoutAllRes.status).toBe(200);

    const meAfterLogoutAll = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${opToken2}`);
    expect(meAfterLogoutAll.status).toBe(401);
  });

  it('SEC-03: propagates role permission revocations immediately across independent RoleService instances', async () => {
    const svcA = new RoleService();
    const svcB = new RoleService();
    const created = await svcA.createRole(
      { key: 'CROSS_INST_ROLE', displayName: 'Cross Instance', description: '', permissions: ['grn:view', 'grn:create'], hasGlobalFacilityScope: false },
      'usr-sec12-sa',
    );
    expect((await svcB.resolvePermissionsForUser({ role: 'OPERATOR', roleId: created.id })).permissions).toEqual(['grn:view', 'grn:create']);

    await svcA.updateRole(created.id, { permissions: ['grn:view'] }, 'usr-sec12-sa');
    expect((await svcB.resolvePermissionsForUser({ role: 'OPERATOR', roleId: created.id })).permissions).toEqual(['grn:view']);
    await RoleModel.deleteOne({ id: created.id }).exec();
  });

  it('SEC-04 & SEC-05: /refresh does not reset login rate limit, and DISABLED/LOCKED wrong-password probes return 401 Invalid credentials', async () => {
    await seedCustomUser({ id: 'usr-sec12-active', username: 'sec12.active', password: PASS, role: 'OPERATOR', facilityIds: ['fac-a'] });
    await seedCustomUser({ id: 'usr-sec12-disabled', username: 'sec12.disabled', password: PASS, role: 'OPERATOR', facilityIds: ['fac-a'], status: 'DISABLED' });

    const activeLogin = await request(app).post('/api/auth/login').send({ username: 'sec12.active', password: PASS });
    const rawCookies = activeLogin.headers['set-cookie'] as unknown as string[] | string;
    const refreshCookie = (Array.isArray(rawCookies) ? rawCookies[0] : rawCookies).split(';')[0];

    for (let i = 0; i < 9; i++) {
      const fail = await request(app).post('/api/auth/login').send({ username: 'sec12.active', password: 'WrongPassword!' });
      expect(fail.status).toBe(401);
      expect(fail.body.error).toBe('Invalid credentials');
    }

    const refreshRes = await request(app).post('/api/auth/refresh').set('Cookie', [refreshCookie]);
    expect(refreshRes.status).toBe(200);

    const tenthFail = await request(app).post('/api/auth/login').send({ username: 'sec12.active', password: 'WrongPassword!' });
    expect(tenthFail.status).toBe(401);
    expect(tenthFail.body.error).toBe('Invalid credentials');

    const eleventh = await request(app).post('/api/auth/login').send({ username: 'sec12.active', password: PASS });
    expect(eleventh.status).toBe(429);

    setDefaultRateLimitStore(new MemoryRateLimitStore());
    const disWrong = await request(app).post('/api/auth/login').send({ username: 'sec12.disabled', password: 'WrongPassword!' });
    const disRight = await request(app).post('/api/auth/login').send({ username: 'sec12.disabled', password: PASS });
    expect(disWrong.status).toBe(401);
    expect(disWrong.body.error).toBe('Invalid credentials');
    expect(disRight.status).toBe(401);
    expect(disRight.body.error).toBe('Invalid credentials');
  });

  it('SEC-06: rejects signed JWTs missing mandatory exp, iat, iss, aud, or tokenVersion claims', () => {
    const base = {
      userId: 'usr-sec12-jwt',
      username: 'jwt.tester',
      role: 'ADMIN',
      facilityIds: ['fac-a'],
      mustChangePassword: false,
      tokenVersion: 0,
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 300,
    };
    expect(verifyAccessToken(signRawJwt(base, config.jwtSecret), config.jwtSecret)?.userId).toBe('usr-sec12-jwt');
    for (const omitted of ['exp', 'iat', 'iss', 'aud', 'tokenVersion'] as const) {
      const stripped = { ...base };
      delete stripped[omitted];
      expect(verifyAccessToken(signRawJwt(stripped, config.jwtSecret), config.jwtSecret)).toBeNull();
    }
    expect(verifyAccessToken(signRawJwt({ ...base, iss: 'other-issuer' }, config.jwtSecret), config.jwtSecret)).toBeNull();
  });

  it('SEC-07: exportStockSummary sanitizes Content-Disposition filename header', async () => {
    const headers: Record<string, string> = {};
    const mockRes = { setHeader: (k: string, v: string) => { headers[k] = v; }, write: () => {}, end: () => {} };
    await exportStockSummary('fac-a"\r\nX-Injected: evil', mockRes as never, 'usr-sec12-sa');
    expect(headers['Content-Disposition']).toBe('attachment; filename="stock-summary-fac-a___X-Injected__evil.csv"');
  });
});
