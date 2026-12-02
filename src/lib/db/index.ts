import Database from "better-sqlite3";
import { createClient, Client, InArgs } from "@libsql/client";
import path from "path";
import fs from "fs";

export interface ExecResult {
  changes: number;
}

export interface DbTx {
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<ExecResult>;
}

export interface DbClient extends DbTx {
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T>;
  isHosted(): boolean;
}

const DB_PATH = path.join(process.cwd(), "resqnet.db");
const SCHEMA_PATH = path.join(process.cwd(), "src", "lib", "db", "schema.sql");

// Global singletons across Next.js hot reloads
const globalForDb = globalThis as unknown as {
  __resqnetSqlite?: Database.Database;
  __resqnetLibsql?: Client;
  __resqnetClient?: DbClient;
  __resqnetTxMutex?: Promise<void>;
  __resqnetMigrated?: boolean;
};

/**
 * Legacy synchronous accessor kept for backward compatibility during transition.
 * Prefer `await getDbClient()` so both local SQLite and hosted Turso work seamlessly.
 */
export function getDb(): Database.Database {
  if (!globalForDb.__resqnetSqlite) {
    const sqlite = new Database(DB_PATH);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    if (fs.existsSync(SCHEMA_PATH)) {
      const schema = fs.readFileSync(SCHEMA_PATH, "utf-8");
      sqlite.exec(schema);
    }
    globalForDb.__resqnetSqlite = sqlite;
  }
  return globalForDb.__resqnetSqlite;
}

function normalizeArgs(params?: unknown[]): InArgs {
  if (!params || params.length === 0) return [];
  return params.map((v) => (v === undefined ? null : v)) as InArgs;
}

function createLocalSqliteAdapter(): DbClient {
  const sqlite = getDb();

  const makeTx = (): DbTx => ({
    async get<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      return sqlite.prepare(sql).get(...(params ?? [])) as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      return sqlite.prepare(sql).all(...(params ?? [])) as T[];
    },
    async run(sql: string, params?: unknown[]) {
      const info = sqlite.prepare(sql).run(...(params ?? []));
      return { changes: Number(info.changes ?? 0) };
    },
  });

  const baseTx = makeTx();

  return {
    ...baseTx,
    isHosted: () => false,
    async exec(sql: string) {
      sqlite.exec(sql);
    },
    async transaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
      // Serialize write transactions on the single local SQLite connection
      const prev = globalForDb.__resqnetTxMutex ?? Promise.resolve();
      let release!: () => void;
      globalForDb.__resqnetTxMutex = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      try {
        sqlite.exec("BEGIN IMMEDIATE");
        try {
          const result = await fn(baseTx);
          sqlite.exec("COMMIT");
          return result;
        } catch (err) {
          try {
            sqlite.exec("ROLLBACK");
          } catch {}
          throw err;
        }
      } finally {
        release();
      }
    },
  };
}

function createTursoAdapter(): DbClient {
  if (!globalForDb.__resqnetLibsql) {
    globalForDb.__resqnetLibsql = createClient({
      url: process.env.TURSO_DATABASE_URL!,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
  }
  const client = globalForDb.__resqnetLibsql;

  return {
    isHosted: () => true,
    async get<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await client.execute({ sql, args: normalizeArgs(params) });
      return (res.rows[0] as unknown as T) ?? undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await client.execute({ sql, args: normalizeArgs(params) });
      return res.rows as unknown as T[];
    },
    async run(sql: string, params?: unknown[]) {
      const res = await client.execute({ sql, args: normalizeArgs(params) });
      return { changes: Number(res.rowsAffected ?? 0) };
    },
    async exec(sql: string) {
      await client.executeMultiple(sql);
    },
    async transaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
      const tx = await client.transaction("write");
      const wrapped: DbTx = {
        async get<U = Record<string, unknown>>(sql: string, params?: unknown[]) {
          const res = await tx.execute({ sql, args: normalizeArgs(params) });
          return (res.rows[0] as unknown as U) ?? undefined;
        },
        async all<U = Record<string, unknown>>(sql: string, params?: unknown[]) {
          const res = await tx.execute({ sql, args: normalizeArgs(params) });
          return res.rows as unknown as U[];
        },
        async run(sql: string, params?: unknown[]) {
          const res = await tx.execute({ sql, args: normalizeArgs(params) });
          return { changes: Number(res.rowsAffected ?? 0) };
        },
      };
      try {
        const result = await fn(wrapped);
        await tx.commit();
        return result;
      } catch (err) {
        try {
          await tx.rollback();
        } catch {}
        throw err;
      }
    },
  };
}

export async function ensureMigrated(client: DbClient): Promise<void> {
  if (globalForDb.__resqnetMigrated) return;
  if (fs.existsSync(SCHEMA_PATH)) {
    const schema = fs.readFileSync(SCHEMA_PATH, "utf-8");
    await client.exec(schema);
  }

  // Idempotent column migrations for pre-existing `requests` tables
  const cols = await client.all<{ name: string }>("PRAGMA table_info(requests)");
  const existing = new Set(cols.map((c) => c.name));
  const additions: Array<[string, string]> = [
    ["expires_at", "TEXT"],
    ["accepted_by_ngo_id", "TEXT"],
    ["accepted_at", "TEXT"],
    ["escalated_at", "TEXT"],
    ["incident_type", "TEXT"],
    ["emergency_type", "TEXT"],
    ["headcount", "INTEGER DEFAULT 1"],
    ["injuries", "TEXT"],
    ["mobility_needs", "TEXT"],
    ["location_text", "TEXT"],
    ["medical_consent", "INTEGER DEFAULT 0"],
    ["citizen_user_id", "TEXT"],
    ["acknowledged_at", "TEXT"],
    ["acknowledged_by", "TEXT"],
  ];

  for (const [col, def] of additions) {
    if (!existing.has(col)) {
      await client.run(`ALTER TABLE requests ADD COLUMN ${col} ${def}`);
    }
  }

  // Idempotent column migrations for `incidents`
  const incCols = await client.all<{ name: string }>("PRAGMA table_info(incidents)");
  const incExisting = new Set(incCols.map((c) => c.name));
  const incAdditions: Array<[string, string]> = [
    ["ml_insights", "TEXT"],
    ["injured_count", "INTEGER"],
    ["trapped_count", "INTEGER"],
    ["fire_spreading", "INTEGER"],
    ["water_level", "REAL"],
    ["structural_damage", "INTEGER"],
    ["unconscious", "INTEGER"],
    ["vehicles_involved", "INTEGER"],
  ];
  for (const [col, def] of incAdditions) {
    if (!incExisting.has(col)) {
      await client.run(`ALTER TABLE incidents ADD COLUMN ${col} ${def}`);
    }
  }

  // Helpful indexes for countdown expiration, recipients, events & Pi ML queue
  await client.exec(`
    CREATE INDEX IF NOT EXISTS idx_requests_status_expires ON requests(status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_recipients_ngo ON request_recipients(ngo_id, view_status);
    CREATE INDEX IF NOT EXISTS idx_events_request_ts ON request_events(request_id, ts);
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON automation_jobs(status, ts);
    CREATE INDEX IF NOT EXISTS idx_ml_jobs_status ON ml_analysis_jobs(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_ml_analysis_status ON incident_ml_analysis(analysis_status);
    CREATE INDEX IF NOT EXISTS idx_api_metrics_timestamp ON api_request_metrics(timestamp);
    CREATE INDEX IF NOT EXISTS idx_api_metrics_endpoint_ts ON api_request_metrics(endpoint, timestamp);
  `);

  globalForDb.__resqnetMigrated = true;
}

export async function getDbClient(): Promise<DbClient> {
  if (!globalForDb.__resqnetClient) {
    const useTurso = Boolean(process.env.TURSO_DATABASE_URL && process.env.TURSO_DATABASE_URL.trim().length > 0);
    globalForDb.__resqnetClient = useTurso ? createTursoAdapter() : createLocalSqliteAdapter();
  }
  await ensureMigrated(globalForDb.__resqnetClient);
  return globalForDb.__resqnetClient;
}

export default getDb;
