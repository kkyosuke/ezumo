import { Database } from "bun:sqlite";
import type { D1Database, D1Result } from "@cloudflare/workers-types";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const DRIZZLE_DIR = resolve(import.meta.dir, "../../drizzle");

interface PreparedRunMeta {
  changes: number;
  last_row_id: number;
  duration: number;
  changed_db: boolean;
  size_after: number;
  rows_read: number;
  rows_written: number;
}

class SqliteD1PreparedStatement {
  private readonly db: Database;
  private readonly sql: string;
  private readonly params: unknown[];

  constructor(db: Database, sql: string, params: unknown[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): SqliteD1PreparedStatement {
    return new SqliteD1PreparedStatement(this.db, this.sql, values);
  }

  private normalizeParams(): (string | number | Uint8Array | null)[] {
    if (this.params.length > 100) {
      throw new Error(
        `D1_ERROR: too many SQL variables (${this.params.length} > 100 limit per statement)`,
      );
    }
    return this.params.map((value) => {
      if (value === undefined || value === null) {
        return null;
      }
      if (typeof value === "boolean") {
        return value ? 1 : 0;
      }
      if (value instanceof Date) {
        return value.getTime();
      }
      if (typeof value === "string" || typeof value === "number" || value instanceof Uint8Array) {
        return value;
      }
      return String(value);
    });
  }

  private createMeta(changes: number, lastRowId: number, rowsRead: number): PreparedRunMeta {
    return {
      changes,
      last_row_id: lastRowId,
      duration: 0,
      changed_db: changes > 0,
      size_after: 0,
      rows_read: rowsRead,
      rows_written: changes,
    };
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const stmt = this.db.query<Record<string, unknown>, (string | number | Uint8Array | null)[]>(
      this.sql,
    );
    const row = stmt.get(...this.normalizeParams());
    if (!row) {
      return null;
    }
    if (colName !== undefined) {
      return (row[colName] as T) ?? null;
    }
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{
    results: T[];
    success: true;
    meta: PreparedRunMeta;
  }> {
    const stmt = this.db.query<T, (string | number | Uint8Array | null)[]>(this.sql);
    const rows = stmt.all(...this.normalizeParams());
    return {
      results: rows,
      success: true,
      meta: this.createMeta(0, 0, rows.length),
    };
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const stmt = this.db.query<unknown[], (string | number | Uint8Array | null)[]>(this.sql);
    const rows = stmt.values(...this.normalizeParams());
    if (options?.columnNames) {
      return [stmt.columnNames as unknown as T, ...(rows as unknown as T[])];
    }
    return rows as unknown as T[];
  }

  async run(): Promise<{
    results: unknown[];
    success: true;
    meta: PreparedRunMeta;
  }> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.normalizeParams());
    return {
      results: [],
      success: true,
      meta: this.createMeta(Number(info.changes), Number(info.lastInsertRowid), 0),
    };
  }

  executeSync(): {
    results: unknown[];
    success: true;
    meta: PreparedRunMeta;
  } {
    const trimmed = this.sql.trim().toUpperCase();
    const returnsRows =
      trimmed.startsWith("SELECT") ||
      trimmed.startsWith("PRAGMA") ||
      trimmed.includes(" RETURNING ");
    if (returnsRows) {
      const stmt = this.db.query<Record<string, unknown>, (string | number | Uint8Array | null)[]>(
        this.sql,
      );
      const rows = stmt.all(...this.normalizeParams());
      return {
        results: rows,
        success: true,
        meta: this.createMeta(0, 0, rows.length),
      };
    }
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.normalizeParams());
    return {
      results: [],
      success: true,
      meta: this.createMeta(Number(info.changes), Number(info.lastInsertRowid), 0),
    };
  }
}

export interface CreateTestSqliteD1Options {
  readonly migrationFilter?: (filename: string) => boolean;
}

export function createTestSqliteD1(options?: CreateTestSqliteD1Options): {
  readonly d1: D1Database;
  readonly sqlite: Database;
  readonly close: () => void;
} {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");

  const migrationFiles = readdirSync(DRIZZLE_DIR)
    .filter((file) => file.endsWith(".sql"))
    .filter((file) => (options?.migrationFilter ? options.migrationFilter(file) : true))
    .toSorted();
  for (const file of migrationFiles) {
    const sqlContent = readFileSync(resolve(DRIZZLE_DIR, file), "utf8");
    const statements = sqlContent
      .split("--> statement-breakpoint")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    for (const statement of statements) {
      sqlite.exec(statement);
    }
  }

  const d1 = {
    prepare(query: string) {
      return new SqliteD1PreparedStatement(sqlite, query);
    },
    async batch<T = unknown>(statements: readonly SqliteD1PreparedStatement[]) {
      const tx = sqlite.transaction((stmts: readonly SqliteD1PreparedStatement[]) =>
        stmts.map((stmt) => stmt.executeSync()),
      );
      return tx(statements) as unknown as D1Result<T>[];
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
    withSession() {
      return d1;
    },
  } as unknown as D1Database;

  return {
    d1,
    sqlite,
    close: () => sqlite.close(),
  };
}
