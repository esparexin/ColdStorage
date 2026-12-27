import { AsyncLocalStorage } from 'node:async_hooks';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { NextFunction, Request, Response } from 'express';
import type { MongoClient } from 'mongodb';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

type LoopHistogram = ReturnType<typeof monitorEventLoopDelay>;

interface RequestMetricsContext {
  startNs: bigint;
  dbQueries: number;
  dbDurationMs: number;
}

const metricsStorage = new AsyncLocalStorage<RequestMetricsContext>();
const monitoredClients = new WeakSet<MongoClient>();

let loopHistogram: LoopHistogram | null = null;
let runtimeMetricsTimer: NodeJS.Timeout | null = null;

function toMs(ns: bigint): number {
  return Number((Number(ns) / 1e6).toFixed(2));
}

/** Attaches read-only driver command timing once per MongoClient instance. */
export function attachMongoCommandMonitor(client: MongoClient | undefined | null): void {
  if (!client || monitoredClients.has(client)) return;
  monitoredClients.add(client);

  const inFlight = new Map<number, RequestMetricsContext>();
  const record = (requestId: number, duration: number): void => {
    const store = inFlight.get(requestId);
    if (!store) return;
    inFlight.delete(requestId);
    store.dbQueries += 1;
    store.dbDurationMs += duration;
  };

  client.on('commandStarted', (event) => {
    if (event.commandName === 'createIndexes') return;
    const store = metricsStorage.getStore();
    if (store) inFlight.set(event.requestId, store);
  });
  client.on('commandSucceeded', (event) => record(event.requestId, event.duration));
  client.on('commandFailed', (event) => record(event.requestId, event.duration));
}

/** Captures per-request Server-Timing (DB + app durations) and slow-path warnings. */
export function observabilityMiddleware(req: Request, res: Response, next: NextFunction): void {
  const store: RequestMetricsContext = {
    startNs: process.hrtime.bigint(),
    dbQueries: 0,
    dbDurationMs: 0,
  };

  metricsStorage.run(store, () => {
    let timingApplied = false;
    const origWriteHead = res.writeHead.bind(res) as (...args: unknown[]) => Response;
    const applyTimingHeader = (): void => {
      if (timingApplied || res.headersSent) return;
      timingApplied = true;
      const totalMs = toMs(process.hrtime.bigint() - store.startNs);
      const dbMs = Number(store.dbDurationMs.toFixed(2));
      const value = `db;dur=${dbMs};desc="${store.dbQueries}q", app;dur=${totalMs}`;
      const existing = res.getHeader('Server-Timing');
      res.setHeader('Server-Timing', existing ? `${String(existing)}, ${value}` : value);
    };

    res.writeHead = function (this: Response, ...args: unknown[]): Response {
      applyTimingHeader();
      return origWriteHead(...args);
    } as typeof res.writeHead;

    res.on('finish', () => {
      if (process.env.NODE_ENV === 'test') return;
      const totalMs = toMs(process.hrtime.bigint() - store.startNs);
      if (totalMs >= config.slowRequestLogMs || store.dbQueries >= config.slowQueryCountThreshold) {
        logger.warn('Slow HTTP request', {
          method: req.method,
          path: (req.originalUrl || req.path).split('?')[0],
          status: res.statusCode,
          totalMs,
          dbMs: Number(store.dbDurationMs.toFixed(2)),
          dbQueries: store.dbQueries,
        });
      }
    });

    next();
  });
}

/** Returns current process memory and event-loop lag snapshot for observability logs. */
export function getRuntimeMetricsSnapshot() {
  const mem = process.memoryUsage();
  const lag = loopHistogram
    ? {
        p50Ms: Number((loopHistogram.percentile(50) / 1e6).toFixed(2)),
        p95Ms: Number((loopHistogram.percentile(95) / 1e6).toFixed(2)),
        maxMs: Number((loopHistogram.max / 1e6).toFixed(2)),
      }
    : null;
  return {
    uptimeSeconds: Math.round(process.uptime()),
    memoryMb: {
      rss: Math.round(mem.rss / (1024 * 1024)),
      heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
      heapTotal: Math.round(mem.heapTotal / (1024 * 1024)),
    },
    eventLoopLag: lag,
  };
}

/** Starts unref'd periodic event-loop lag and memory monitoring outside test mode. */
export function startRuntimeMetricsMonitor(intervalMs = config.runtimeMetricsIntervalMs): void {
  if (runtimeMetricsTimer) return;
  loopHistogram = monitorEventLoopDelay({ resolution: config.eventLoopLagResolutionMs });
  loopHistogram.enable();
  runtimeMetricsTimer = setInterval(() => {
    const snap = getRuntimeMetricsSnapshot();
    if (snap.eventLoopLag && snap.eventLoopLag.p95Ms > config.eventLoopLagWarnMs) {
      logger.warn('Event loop lag elevated', snap);
    }
    loopHistogram?.reset();
  }, intervalMs);
  runtimeMetricsTimer.unref?.();
}

export function stopRuntimeMetricsMonitor(): void {
  if (runtimeMetricsTimer) {
    clearInterval(runtimeMetricsTimer);
    runtimeMetricsTimer = null;
  }
  loopHistogram?.disable();
  loopHistogram = null;
}
