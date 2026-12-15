/**
 * The subset of expo-sqlite's async API the app uses. On the phone it is expo-sqlite itself; in tests it
 * is node:sqlite behind a thin adapter (test/node-db.ts), so the same SQL runs in both.
 */
export type Param = string | number | null;

export interface SqlDb {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: Param[]): Promise<{ changes: number; lastInsertRowId: number }>;
  getAllAsync<T>(sql: string, ...params: Param[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...params: Param[]): Promise<T | null>;
  withTransactionAsync(work: () => Promise<void>): Promise<void>;
}

const MIGRATIONS = [
  `
  CREATE TABLE tasks (
    id        TEXT PRIMARY KEY,
    sequence  INTEGER NOT NULL,
    data      TEXT NOT NULL
  );

  -- Everything the driver did that the server has not confirmed yet, oldest first.
  CREATE TABLE outbox (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id       TEXT NOT NULL UNIQUE,
    kind            TEXT NOT NULL CHECK (kind IN ('event', 'document')),
    task_id         TEXT,
    payload         TEXT NOT NULL,
    state           TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'failed')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    last_error      TEXT,
    error_code      TEXT,
    created_at      TEXT NOT NULL
  );

  -- Photographed documents: the local file until it is uploaded, then the server's reading of it.
  CREATE TABLE documents (
    client_id  TEXT PRIMARY KEY,
    task_id    TEXT,
    file_uri   TEXT NOT NULL,
    note       TEXT,
    created_at TEXT NOT NULL,
    server     TEXT
  );

  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
];

/** Applies migrations in order, tracked by PRAGMA user_version. */
export async function migrate(db: SqlDb): Promise<void> {
  await db.execAsync("PRAGMA journal_mode = WAL;");
  const row = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
  const current = row?.user_version ?? 0;
  for (let v = current; v < MIGRATIONS.length; v++) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[v]!);
      await db.execAsync(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
