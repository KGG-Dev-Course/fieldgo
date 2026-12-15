import { DatabaseSync } from "node:sqlite";
import type { Param, SqlDb } from "../src/core/db";

/** expo-sqlite's async API over node:sqlite, so tests run the app's real SQL. */
export function nodeDb(path = ":memory:"): SqlDb & { close(): void } {
  const db = new DatabaseSync(path);
  let depth = 0;
  return {
    async execAsync(sql) {
      db.exec(sql);
    },
    async runAsync(sql, ...params: Param[]) {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    async getAllAsync<T>(sql: string, ...params: Param[]) {
      return db.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, ...params: Param[]) {
      return (db.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async withTransactionAsync(work) {
      // Nested calls join the outer transaction, as they would on one expo-sqlite connection.
      if (depth++ === 0) db.exec("BEGIN");
      try {
        await work();
        if (depth === 1) db.exec("COMMIT");
      } catch (e) {
        if (depth === 1) db.exec("ROLLBACK");
        throw e;
      } finally {
        depth--;
      }
    },
    close: () => db.close(),
  };
}
