import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";

export interface QueryResultLike<TRow = Record<string, unknown>> {
  rows: TRow[];
  rowCount: number | null;
}

export interface DbClientLike {
  query<TRow = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResultLike<TRow>>;
  release(): void;
}

export interface DbPoolLike {
  query<TRow = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResultLike<TRow>>;
  connect(): Promise<DbClientLike>;
  exec?(sql: string): Promise<void>;
  end(): Promise<void>;
}

/**
 * Wraps PGlite (genuine WASM PostgreSQL) with a pg.Pool-compatible interface
 * and FIFO lease mutex so BEGIN / SAVEPOINT / COMMIT transactions never interleave.
 */
export class PGlitePool implements DbPoolLike {
  private readonly pglite: PGlite;
  private leaseChain: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(dataDir?: string) {
    this.pglite = dataDir && dataDir !== "memory://" ? new PGlite(dataDir) : new PGlite();
  }

  private acquireLease(): Promise<() => void> {
    let releaseFn!: () => void;
    const nextLease = new Promise<void>((resolve) => {
      releaseFn = resolve;
    });
    const prev = this.leaseChain;
    this.leaseChain = prev.then(() => nextLease);
    return prev.then(() => releaseFn);
  }

  async exec(sql: string): Promise<void> {
    const release = await this.acquireLease();
    try {
      await this.pglite.exec(sql);
    } finally {
      release();
    }
  }

  async query<TRow = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResultLike<TRow>> {
    const release = await this.acquireLease();
    try {
      const res = await this.pglite.query<TRow>(text, values);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
      };
    } finally {
      release();
    }
  }

  async connect(): Promise<DbClientLike> {
    const releaseLease = await this.acquireLease();
    let released = false;
    return {
      query: async <TRow = Record<string, unknown>>(
        text: string,
        values?: unknown[],
      ): Promise<QueryResultLike<TRow>> => {
        if (released) {
          throw new Error("Cannot query on a released DbClient");
        }
        const res = await this.pglite.query<TRow>(text, values);
        return {
          rows: res.rows,
          rowCount: res.affectedRows ?? res.rows.length,
        };
      },
      release: () => {
        if (!released) {
          released = true;
          releaseLease();
        }
      },
    };
  }

  async end(): Promise<void> {
    if (!this.closed) {
      this.closed = true;
      await this.pglite.close();
    }
  }
}

/**
 * Wraps native pg.Pool with identical DbPoolLike interface for PostgreSQL 16 production clusters.
 */
export class NativePgPool implements DbPoolLike {
  private readonly pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({
      connectionString,
      max: 20,
      idleTimeoutMillis: 30_000,
    });
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async query<TRow = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResultLike<TRow>> {
    const res = await this.pool.query<TRow & pg.QueryResultRow>(text, values);
    return {
      rows: res.rows,
      rowCount: res.rowCount,
    };
  }

  async connect(): Promise<DbClientLike> {
    const client = await this.pool.connect();
    return {
      query: async <TRow = Record<string, unknown>>(
        text: string,
        values?: unknown[],
      ): Promise<QueryResultLike<TRow>> => {
        const res = await client.query<TRow & pg.QueryResultRow>(text, values);
        return {
          rows: res.rows,
          rowCount: res.rowCount,
        };
      },
      release: () => client.release(),
    };
  }

  async end(): Promise<void> {
    await this.pool.end();
  }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");

export function createDbPool(options?: { databaseUrl?: string; dataDir?: string }): DbPoolLike {
  const url = options?.databaseUrl ?? process.env.DATABASE_URL;
  if (url && (url.startsWith("postgres://") || url.startsWith("postgresql://"))) {
    return new NativePgPool(url);
  }
  if (url === "memory://") {
    return new PGlitePool("memory://");
  }
  const defaultDir =
    options?.dataDir ?? path.resolve(__dirname, "../../../.pglite-data");
  if (defaultDir !== "memory://") {
    fs.mkdirSync(defaultDir, { recursive: true });
  }
  return new PGlitePool(defaultDir);
}

export async function runMigrations(db: DbPoolLike): Promise<string[]> {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  // Serialize concurrent DDL migrations across api-gateway & worker-indexer on native PostgreSQL
  if (db instanceof NativePgPool) {
    const client = await db.connect();
    try {
      await client.query("SELECT pg_advisory_lock(90421001)");
      try {
        for (const file of files) {
          const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
          await client.query(sql);
        }
      } finally {
        await client.query("SELECT pg_advisory_unlock(90421001)").catch(() => {});
      }
    } finally {
      client.release();
    }
    return files;
  }

  for (const file of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    if (db.exec) {
      await db.exec(sql);
    } else {
      await db.query(sql);
    }
  }
  return files;
}

export * from "./seed.js";
