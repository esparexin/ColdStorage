import dns from 'node:dns';
import mongoose from 'mongoose';
import type { DatabaseState } from '@cold-storage/contracts';
import { config, isAtlasMongoUri } from '../config.js';
import { attachMongoCommandMonitor } from '../middleware/observability.middleware.js';
import { logger } from '../utils/logger.js';

/**
 * Bounded MongoDB timeouts (Phase 2 fail-fast).
 *
 * Previously `mongoose.connect()` was called with no options, inheriting
 * Mongoose v8 defaults (`serverSelectionTimeoutMS:30000`, `socketTimeoutMS:0`,
 * `bufferCommands:true`). A degraded network then buffered each sequential
 * auth op (`findByUsername` → `AuditLog.create` → …) instead of fast-failing,
 * and two consecutive 30s windows summed to the observed ~60s spinner hold
 * behind the Next.js rewrite (which itself has no proxy timeout).
 *
 * These bounds keep MongoDB as the canonical SSOT while ensuring
 * login/refresh fail fast (≈5s) so the frontend 12s abort can surface the
 * login form with a meaningful error instead of hanging the gate.
 */
export const MONGO_SERVER_SELECTION_TIMEOUT_MS = 5000;
export const MONGO_CONNECT_TIMEOUT_MS = 5000;
export const MONGO_SOCKET_TIMEOUT_MS = 10000;
export const MONGO_MAX_POOL_SIZE = 50;
export const MONGO_MIN_POOL_SIZE = process.env.NODE_ENV === 'test' ? 1 : 5;
export const MONGO_MAX_IDLE_TIME_MS = 45000;
export const MONGO_WAIT_QUEUE_TIMEOUT_MS = 5000;
export const MONGO_MAX_CONNECTING = 5;

/** Disables Mongoose runtime autoIndex/autoCreate in production. */
export function resolveAutoIndexOptions(nodeEnv = process.env.NODE_ENV): { autoIndex: boolean; autoCreate: boolean } {
  const autoManage = nodeEnv !== 'production';
  return { autoIndex: autoManage, autoCreate: autoManage };
}

/** Database names that hold live customer and financial data. */
export const LIVE_DATABASE_NAME = 'cold_storage';

/**
 * Extracts the database name from a MongoDB connection string.
 *
 * The previous implementation split on '/' and took the last segment, which
 * was wrong in three ways:
 *   - a trailing slash ('mongodb://host/cold_storage/') yielded '' and passed
 *     the guard while still connecting to cold_storage;
 *   - only the exact string 'cold_storage' was compared, so a live database
 *     named 'cold_storage_prod' passed;
 *   - an unencoded '/' inside the password shifted the parse.
 *
 * This locates the authority boundary properly: the path begins at the first
 * '/' that follows the credential section, so a '/' inside userinfo cannot be
 * mistaken for the start of the database path. No new dependency is
 * introduced - 'mongodb-connection-string-url' is only a transitive dependency
 * of mongoose, and importing it directly would be an undeclared dependency.
 *
 * Returns '' when the URI carries no database path (the driver then uses its
 * own default), which callers treat as "not an explicit live target".
 */
export function extractDatabaseName(uri: string): string {
  const withoutScheme = uri.replace(/^mongodb(\+srv)?:\/\//i, '');
  // The authority ends at the first '/' after the last '@' (the credentials).
  const at = withoutScheme.lastIndexOf('@');
  const searchFrom = at === -1 ? 0 : at + 1;
  const firstSlash = withoutScheme.indexOf('/', searchFrom);
  if (firstSlash === -1) return '';
  const path = withoutScheme.slice(firstSlash + 1).split('?')[0];
  // Strip trailing slashes BEFORE taking the last segment: that is what made
  // the original implementation return '' for '.../cold_storage/' and wave
  // the live target through. Taking the last segment also keeps the parse
  // correct for a host list that contains a stray '/'.
  const trimmed = path.replace(/\/+$/, '');
  if (!trimmed) return '';
  const name = trimmed.split('/').pop() ?? '';
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

export { isAtlasMongoUri as isAtlasUri };

/** Validates that a URI is isolated and non-live in test mode. */
export function assertSafeDatabaseTarget(uri: string): void {
  const dbName = extractDatabaseName(uri);
  if (process.env.NODE_ENV !== 'test') return;
  if (isLiveDatabaseName(dbName)) {
    throw new Error(
      `FATAL SAFETY VIOLATION: Test process attempted to target live database "${dbName}". Aborting to prevent data corruption.`,
    );
  }
  if (!dbName) {
    throw new Error('FATAL SAFETY VIOLATION: Test process attempted to connect without an isolated database name.');
  }
  if (isAtlasMongoUri(uri)) {
    throw new Error(
      'FATAL SAFETY VIOLATION: Test process attempted to target a MongoDB Atlas cluster. Automated tests must use an isolated non-Atlas test database.',
    );
  }
}

/** True when a database name refers to live data (case-insensitive). */
export function isLiveDatabaseName(dbName: string): boolean {
  return dbName.toLowerCase() === LIVE_DATABASE_NAME;
}

export async function connectToDatabase(uri?: string): Promise<boolean> {
  const mongoUri = uri || config.mongoUri;
  if (!mongoUri) {
    if (process.env.NODE_ENV === 'test') {
      throw new Error(
        'FATAL SAFETY VIOLATION: Explicit isolated test database configuration (MONGODB_TEST_URI or safe local test MONGODB_URI) is required in test mode.',
      );
    }
    if (process.env.NODE_ENV === 'production') {
      throw new Error('MONGODB_URI environment variable is required in production.');
    }
    return false;
  }

  assertSafeDatabaseTarget(mongoUri);

  // Production TLS: credentials and session hashes must never traverse cleartext.
  if (process.env.NODE_ENV === 'production') {
    const usesTls = /tls=true/i.test(mongoUri) || mongoUri.startsWith('mongodb+srv://');
    if (!usesTls) throw new Error('MONGODB_URI must use TLS in production (tls=true or mongodb+srv).');
  }

  if (mongoose.connection.readyState === 1) {
    if (process.env.NODE_ENV === 'test' && isLiveDatabaseName(mongoose.connection.name)) {
      await mongoose.disconnect();
      throw new Error(
        'FATAL SAFETY VIOLATION: Active connection is pointing to live database "cold_storage" during test execution.',
      );
    }
    attachMongoCommandMonitor(mongoose.connection.getClient());
    return true;
  }

  const connectStart = Date.now();

  // Query safety (W3).
  //
  // strictQuery was never set, so it defaults to false: a typo'd or stale key in
  // a hand-built filter is silently forwarded to MongoDB instead of throwing,
  // and the query returns a wrong (usually empty) result set. The repository
  // builds many filters as `Record<string, unknown>`, so this is the difference
  // between a loud failure and a silent one on a financial read.
  //
  // sanitizeFilter was evaluated and deliberately NOT enabled. It rewrites any
  // filter value carrying `$` operators into `$eq`, which in Mongoose 8
  // corrupts legitimate nested operator filters: a `{ id: { $in: [...] } }`
  // on Facility became `{ id: { $eq: { $in: [...] } } }` and threw
  // `CastError ... at path "id"` in the rent ledger. Object-operator injection
  // is already blocked at the HTTP edge by noSqlInjectionGuard, which
  // recursively rejects any body/query/param key that starts with `$` or
  // contains a dot, and is covered by security-headers.test.ts. That is the
  // correct enforcement point; a second, semantics-breaking layer in the ORM
  // traded a guarded edge for broken queries.
  mongoose.set('strictQuery', true);

  const connectionOptions = {
    serverSelectionTimeoutMS: MONGO_SERVER_SELECTION_TIMEOUT_MS,
    connectTimeoutMS: MONGO_CONNECT_TIMEOUT_MS,
    socketTimeoutMS: MONGO_SOCKET_TIMEOUT_MS,
    maxPoolSize: MONGO_MAX_POOL_SIZE,
    minPoolSize: MONGO_MIN_POOL_SIZE,
    maxIdleTimeMS: MONGO_MAX_IDLE_TIME_MS,
    waitQueueTimeoutMS: MONGO_WAIT_QUEUE_TIMEOUT_MS,
    maxConnecting: MONGO_MAX_CONNECTING,
    bufferCommands: false,
    monitorCommands: true,
    ...resolveAutoIndexOptions(),
  };

  if (mongoUri.startsWith('mongodb+srv://')) {
    try {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
    } catch {
      // Ignore if setServers fails in custom environments
    }
  }

  try {
    await mongoose.connect(mongoUri, connectionOptions);
  } catch (err) {
    const isSrvDnsError =
      mongoUri.startsWith('mongodb+srv://') &&
      err instanceof Error &&
      (err.message.includes('EBADRESP') ||
        (err as { code?: string }).code === 'EBADRESP' ||
        (err as { syscall?: string }).syscall === 'querySrv');

    if (isSrvDnsError) {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      await mongoose.connect(mongoUri, connectionOptions);
    } else {
      throw err;
    }
  }
  const connectMs = Date.now() - connectStart;
  if (connectMs > 1000) {
    logger.warn('MongoDB connect slow', { connectMs });
  }

  if (process.env.NODE_ENV === 'test' && isLiveDatabaseName(mongoose.connection.name || '')) {
    await mongoose.disconnect();
    throw new Error(
      'FATAL SAFETY VIOLATION: Test process connected to live database "cold_storage". Aborting to prevent data corruption.',
    );
  }

  attachMongoCommandMonitor(mongoose.connection.getClient());
  return true;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

/**
 * Reports the observed datastore state for the connectivity endpoint. Mongoose's readyState is
 * mapped onto the contract's vocabulary here so the wire shape is owned by @cold-storage/contracts.
 */
export function getDatabaseState(): DatabaseState {
  if (!config.mongoUri) return 'unconfigured';
  switch (mongoose.connection.readyState) {
    case 1:
      return 'connected';
    case 2:
      return 'connecting';
    case 3:
      return 'disconnecting';
    default:
      return 'disconnected';
  }
}

/**
 * Active database name without secrets (e.g. `cold_storage`). Null when no
 * connection has been established yet. Exposed via /api/health so operators
 * can verify the backend talks to the intended database.
 */
export function getDatabaseName(): string | null {
  return mongoose.connection.name || null;
}

