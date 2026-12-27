import { config as loadDotenv } from 'dotenv';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Environment loading (SSOT).
 *
 * `.env.local` at the repository root is the documented local configuration file, but nothing
 * previously loaded it, so every documented variable silently fell back to the defaults below.
 * It is loaded here, before any `process.env` read, and with `override: false` so a real
 * environment variable (CI, container runtime, shell export) always wins over the file.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
loadDotenv({ path: path.join(repoRoot, '.env.local'), override: false, quiet: true });

export interface AppConfig {
  port: number;
  jwtSecret: string;
  accessTokenExpirySeconds: number;
  refreshTokenExpiryDays: number;
  mongoUri?: string;
  upstashRedisRestUrl?: string;
  upstashRedisRestToken?: string;
  rateLimitWindowMsAuth: number;
  rateLimitMaxAuth: number;
  rateLimitWindowMsMutations: number;
  rateLimitMaxMutations: number;
  rateLimitWindowMsGeneral: number;
  rateLimitMaxGeneral: number;
  cloudinaryUrl?: string;
  /** 64 hex characters. Required to run encrypted backups; absent means backups are unconfigured. */
  backupEncryptionKey?: string;
  /** Explicitly configured backup schedule. Disabled unless BACKUP_SCHEDULE_ENABLED=true. */
  backupScheduleEnabled?: boolean;
  /** Scheduler interval in ms. Minimum 60000. Defaults to 24h. */
  backupScheduleIntervalMs?: number;
  /** Off-site provider id (e.g. google-drive). Unset means local-only with documented gap. */
  backupOffsiteProvider?: string;
  /** Off-site destination (folder id / bucket). Optional until provider is wired. */
  backupOffsiteDestination?: string;
  /** Must be true to allow restore writes into live cold_storage. Defaults false. */
  backupAllowLiveRestore?: boolean;
  slowRequestLogMs: number;
  slowQueryCountThreshold: number;
  runtimeMetricsIntervalMs: number;
  eventLoopLagResolutionMs: number;
  eventLoopLagWarnMs: number;
  httpKeepAliveTimeoutMs: number;
  httpHeadersTimeoutMs: number;
  healthIndexCacheTtlMs: number;
  backupStreamCursorBatchSize: number;
  backupStreamJsonChunkDocs: number;
  backupRestoreBatchSize: number;
  importCustomerConcurrency: number;
}

/** Parses and clamps a bounded integer env setting to prevent arbitrary invalid values. */
export function readBoundedIntEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

const isProduction = process.env.NODE_ENV === 'production';

if (isProduction) {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI environment variable is required in production.');
  }
}

/**
 * Minimum accepted length for a supplied `JWT_SECRET`.
 *
 * HMAC-SHA256 gives no strength guarantee from a short key: a 32-character
 * floor keeps a supplied secret from being a single word or a short phrase.
 * `BACKUP_ENCRYPTION_KEY` already asserts 64 hex characters; this is the
 * equivalent guard for the token-signing key.
 */
export const MIN_JWT_SECRET_LENGTH = 32;

/**
 * Resolves the JWT signing secret (SSOT).
 *
 * There is deliberately **no hardcoded fallback**. The previous
 * `'dev-super-secret-jwt-key-cold-storage-2026'` literal was committed to the
 * repository and only guarded by `NODE_ENV === 'production'`, so any staging,
 * preview or container deployment running any other value of `NODE_ENV`
 * signed and verified tokens with a publicly known key. Anyone who had read
 * the repository could mint a token carrying `role: 'SUPER_ADMIN'`.
 *
 * Resolution order:
 *  1. `JWT_SECRET` is set -> validated against {@link MIN_JWT_SECRET_LENGTH}.
 *  2. `NODE_ENV === 'test'` and unset -> an ephemeral per-process random key.
 *     Tests never need a *stable* secret; giving each process a unique random
 *     key is strictly better than a shared literal, because a token forged
 *     with a known constant could never validate against it.
 *  3. Any other environment -> throw at startup.
 */
export function resolveJwtSecret(): string {
  const supplied = process.env.JWT_SECRET;

  if (supplied) {
    if (supplied.length < MIN_JWT_SECRET_LENGTH) {
      throw new Error(
        `JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters (received ${supplied.length}). ` +
          'Generate one with node -e using crypto.randomBytes(48).toString("hex").',
      );
    }
    return supplied;
  }

  if (process.env.NODE_ENV === 'test') {
    return randomBytes(32).toString('hex');
  }

  throw new Error(
    'JWT_SECRET environment variable is required. It has no built-in default; ' +
      'supply at least ' +
      MIN_JWT_SECRET_LENGTH +
      ' characters of entropy.',
  );
}

export function isAtlasMongoUri(uri: string): boolean {
  const trimmed = uri.trim();
  return /^mongodb\+srv:\/\//i.test(trimmed) || /\.mongodb\.net(?:[:/?]|$)/i.test(trimmed);
}

/**
 * Resolves the MongoDB URI with strict environment isolation.
 * In test mode (NODE_ENV === 'test'), automated tests never inherit or rewrite a live
 * database ('cold_storage') or MongoDB Atlas cluster URI. Callers must supply either
 * MONGODB_TEST_URI or a non-Atlas isolated test MONGODB_URI; otherwise fail closed.
 */
export function resolveMongoUri(): string | undefined {
  if (process.env.NODE_ENV === 'test') {
    const explicitTestUri = process.env.MONGODB_TEST_URI?.trim();
    if (explicitTestUri) {
      return explicitTestUri;
    }
    const envUri = process.env.MONGODB_URI?.trim();
    if (!envUri || isAtlasMongoUri(envUri)) {
      return undefined;
    }
    const [withoutQuery] = envUri.split('?');
    const lastSlash = withoutQuery.lastIndexOf('/');
    const dbName = lastSlash === -1 ? '' : withoutQuery.slice(lastSlash + 1).toLowerCase();
    if (!dbName || dbName === 'cold_storage') {
      return undefined;
    }
    return envUri;
  }
  return process.env.MONGODB_URI;
}

const resolvedMongoUri = resolveMongoUri();
if (process.env.NODE_ENV === 'test') {
  if (resolvedMongoUri) {
    process.env.MONGODB_URI = resolvedMongoUri;
  } else {
    delete process.env.MONGODB_URI;
  }
}

const resolvedKeepAliveMs = readBoundedIntEnv('HTTP_KEEP_ALIVE_TIMEOUT_MS', 65_000, 5_000, 300_000);

export const config: AppConfig = {
  port: Number(process.env.PORT) || 4000,
  jwtSecret: resolveJwtSecret(),
  accessTokenExpirySeconds: Number(process.env.ACCESS_TOKEN_EXPIRY_SECONDS) || 900, // 15m
  refreshTokenExpiryDays: Number(process.env.REFRESH_TOKEN_EXPIRY_DAYS) || 7, // 7d
  mongoUri: resolvedMongoUri,
  upstashRedisRestUrl: process.env.UPSTASH_REDIS_REST_URL,
  upstashRedisRestToken: process.env.UPSTASH_REDIS_REST_TOKEN,
  rateLimitWindowMsAuth: Number(process.env.RATE_LIMIT_WINDOW_MS_AUTH) || 15 * 60 * 1000, // 15m
  rateLimitMaxAuth: Number(process.env.RATE_LIMIT_MAX_AUTH) || 10,
  rateLimitWindowMsMutations: Number(process.env.RATE_LIMIT_WINDOW_MS_MUTATIONS) || 5 * 60 * 1000, // 5m
  rateLimitMaxMutations: Number(process.env.RATE_LIMIT_MAX_MUTATIONS) || 5,
  rateLimitWindowMsGeneral: Number(process.env.RATE_LIMIT_WINDOW_MS_GENERAL) || 60 * 1000, // 1m
  rateLimitMaxGeneral: Number(process.env.RATE_LIMIT_MAX_GENERAL) || 200,
  cloudinaryUrl: process.env.CLOUDINARY_URL,
  backupEncryptionKey: process.env.BACKUP_ENCRYPTION_KEY,
  backupScheduleEnabled: process.env.BACKUP_SCHEDULE_ENABLED === 'true',
  backupScheduleIntervalMs: Number(process.env.BACKUP_SCHEDULE_INTERVAL_MS) || 24 * 60 * 60 * 1000,
  backupOffsiteProvider: process.env.BACKUP_OFFSITE_PROVIDER,
  backupOffsiteDestination: process.env.BACKUP_OFFSITE_DESTINATION,
  backupAllowLiveRestore: process.env.BACKUP_ALLOW_LIVE_RESTORE === 'true',
  slowRequestLogMs: readBoundedIntEnv('SLOW_REQUEST_LOG_MS', 500, 50, 60_000),
  slowQueryCountThreshold: readBoundedIntEnv('SLOW_QUERY_COUNT_THRESHOLD', 25, 1, 1_000),
  runtimeMetricsIntervalMs: readBoundedIntEnv('RUNTIME_METRICS_INTERVAL_MS', 60_000, 5_000, 300_000),
  eventLoopLagResolutionMs: readBoundedIntEnv('EVENT_LOOP_LAG_RESOLUTION_MS', 20, 10, 100),
  eventLoopLagWarnMs: readBoundedIntEnv('EVENT_LOOP_LAG_WARN_MS', 50, 10, 5_000),
  httpKeepAliveTimeoutMs: resolvedKeepAliveMs,
  httpHeadersTimeoutMs: Math.max(
    resolvedKeepAliveMs + 1_000,
    readBoundedIntEnv('HTTP_HEADERS_TIMEOUT_MS', 66_000, 6_000, 305_000),
  ),
  healthIndexCacheTtlMs: readBoundedIntEnv('HEALTH_INDEX_CACHE_TTL_MS', 30_000, 0, 300_000),
  backupStreamCursorBatchSize: readBoundedIntEnv('BACKUP_STREAM_CURSOR_BATCH_SIZE', 250, 50, 2_000),
  backupStreamJsonChunkDocs: readBoundedIntEnv('BACKUP_STREAM_JSON_CHUNK_DOCS', 50, 10, 500),
  backupRestoreBatchSize: readBoundedIntEnv('BACKUP_RESTORE_BATCH_SIZE', 500, 50, 2_000),
  importCustomerConcurrency: readBoundedIntEnv('IMPORT_CUSTOMER_CONCURRENCY', 10, 1, 25),
};

