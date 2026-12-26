import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config, readBoundedIntEnv } from '../config.js';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { getRuntimeMetricsSnapshot } from '../middleware/observability.middleware.js';

describe('Request Observability & Server-Timing', () => {
  const app = createApp();

  beforeAll(async () => {
    await connectToDatabase();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('emits Server-Timing with 0 DB queries on datastore-free /health', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    const timing = res.headers['server-timing'];
    expect(timing).toMatch(/db;dur=\d+(\.\d+)?;desc="0q", app;dur=\d+(\.\d+)?/);
  });

  it('counts MongoDB commands per request on /api/health via AsyncLocalStorage and caches index checks', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    const timing = res.headers['server-timing'];
    expect(timing).toMatch(/db;dur=\d+(\.\d+)?;desc="[1-9]\d*q", app;dur=\d+(\.\d+)?/);

    const cachedRes = await request(app).get('/api/health');
    expect(cachedRes.status).toBe(200);
    expect(cachedRes.headers['server-timing']).toMatch(/db;dur=\d+(\.\d+)?;desc="0q", app;dur=\d+(\.\d+)?/);
  });

  it('provides runtime memory and uptime snapshot without secrets', () => {
    const snap = getRuntimeMetricsSnapshot();
    expect(snap.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(snap.memoryMb.rss).toBeGreaterThan(0);
    expect(snap.memoryMb.heapUsed).toBeGreaterThan(0);
  });

  it('clamps and centralizes bounded operational thresholds in config', () => {
    process.env.TEST_BOUNDED_INT = '999999';
    expect(readBoundedIntEnv('TEST_BOUNDED_INT', 500, 50, 60_000)).toBe(60_000);
    process.env.TEST_BOUNDED_INT = 'abc';
    expect(readBoundedIntEnv('TEST_BOUNDED_INT', 500, 50, 60_000)).toBe(500);
    delete process.env.TEST_BOUNDED_INT;
    expect(config.slowRequestLogMs).toBeGreaterThanOrEqual(50);
    expect(config.slowQueryCountThreshold).toBeGreaterThanOrEqual(1);
    expect(config.runtimeMetricsIntervalMs).toBeGreaterThanOrEqual(5_000);
  });
});
