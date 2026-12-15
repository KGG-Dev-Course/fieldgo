import type { FieldDocument, FieldEventType, FieldTask } from "./contracts";
import type { SqlDb } from "./db";

export type Lane = "event" | "document";

export type OutboxItem = {
  seq: number;
  clientId: string;
  kind: Lane;
  taskId: string | null;
  payload: EventPayload | DocumentPayload;
  state: "pending" | "failed";
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
  errorCode: string | null;
  createdAt: string;
};

export type EventPayload = { type: FieldEventType; occurredAt: string; note?: string };
export type DocumentPayload = { fileUri: string; note: string | null };

/** A task as the driver sees it: the server's view, with anything not yet synced laid over it. */
export type TaskView = FieldTask & {
  displayState: FieldTask["state"];
  sync: "synced" | "pending" | "failed";
  syncError: string | null;
  /** The update recorded on this phone, if the server has not confirmed it yet. */
  local: { clientId: string; type: FieldEventType; occurredAt: string } | null;
};

export type DocumentView = {
  clientId: string;
  taskId: string | null;
  fileUri: string;
  note: string | null;
  createdAt: string;
  /** queued: waiting to upload. failed: the server refused it (see error). submitted: read and routed. */
  state: "queued" | "failed" | "submitted";
  error: string | null;
  attempts: number;
  server: FieldDocument | null;
};

const RESULT_OF: Record<FieldEventType, FieldTask["state"]> = {
  PICKED_UP: "done",
  DELIVERED: "done",
  DELIVERY_ATTEMPT_FAILED: "attempted",
};

type OutboxRow = {
  seq: number;
  client_id: string;
  kind: Lane;
  task_id: string | null;
  payload: string;
  state: "pending" | "failed";
  attempts: number;
  next_attempt_at: number;
  last_error: string | null;
  error_code: string | null;
  created_at: string;
};

function toItem(r: OutboxRow): OutboxItem {
  return {
    seq: r.seq,
    clientId: r.client_id,
    kind: r.kind,
    taskId: r.task_id,
    payload: JSON.parse(r.payload),
    state: r.state,
    attempts: r.attempts,
    nextAttemptAt: r.next_attempt_at,
    lastError: r.last_error,
    errorCode: r.error_code,
    createdAt: r.created_at,
  };
}

export class LocalStore {
  constructor(
    private readonly db: SqlDb,
    private readonly now: () => Date = () => new Date(),
  ) {}

  // ---- tasks -------------------------------------------------------------------------------------

  /** Replaces the cached route with the server's. Returns the tasks that were not cached before. */
  async replaceTasks(tasks: FieldTask[]): Promise<FieldTask[]> {
    const before = new Set((await this.db.getAllAsync<{ id: string }>("SELECT id FROM tasks")).map((r) => r.id));
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync("DELETE FROM tasks");
      for (const t of tasks) await this.db.runAsync("INSERT INTO tasks (id, sequence, data) VALUES (?, ?, ?)", t.id, t.sequence, JSON.stringify(t));
    });
    return tasks.filter((t) => !before.has(t.id));
  }

  async tasks(): Promise<TaskView[]> {
    const rows = await this.db.getAllAsync<{ data: string }>("SELECT data FROM tasks ORDER BY sequence");
    const events = await this.#outbox("event");
    return rows.map((r) => view(JSON.parse(r.data) as FieldTask, events));
  }

  async task(id: string): Promise<TaskView | null> {
    const row = await this.db.getFirstAsync<{ data: string }>("SELECT data FROM tasks WHERE id = ?", id);
    if (!row) return null;
    return view(JSON.parse(row.data) as FieldTask, await this.#outbox("event"));
  }

  // ---- recording work ----------------------------------------------------------------------------

  /**
   * Records a status update for a stop. Safe to call twice for the same action (a double tap): while an
   * update of that type is still waiting to sync, the existing one is returned.
   */
  async recordEvent(taskId: string, clientId: string, payload: EventPayload): Promise<string> {
    const existing = (await this.#outbox("event")).find(
      (i) => i.taskId === taskId && i.state === "pending" && (i.payload as EventPayload).type === payload.type,
    );
    if (existing) return existing.clientId;
    await this.db.runAsync(
      "INSERT INTO outbox (client_id, kind, task_id, payload, created_at) VALUES (?, 'event', ?, ?, ?)",
      clientId,
      taskId,
      JSON.stringify(payload),
      this.now().toISOString(),
    );
    return clientId;
  }

  async addDocument(input: { clientId: string; taskId: string | null; fileUri: string; note: string | null }) {
    const at = this.now().toISOString();
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(
        "INSERT INTO documents (client_id, task_id, file_uri, note, created_at) VALUES (?, ?, ?, ?, ?)",
        input.clientId,
        input.taskId,
        input.fileUri,
        input.note,
        at,
      );
      const payload: DocumentPayload = { fileUri: input.fileUri, note: input.note };
      await this.db.runAsync(
        "INSERT INTO outbox (client_id, kind, task_id, payload, created_at) VALUES (?, 'document', ?, ?, ?)",
        input.clientId,
        input.taskId,
        JSON.stringify(payload),
        at,
      );
    });
  }

  async documents(): Promise<DocumentView[]> {
    const rows = await this.db.getAllAsync<{ client_id: string; task_id: string | null; file_uri: string; note: string | null; created_at: string; server: string | null }>(
      "SELECT * FROM documents ORDER BY created_at DESC",
    );
    const queue = new Map((await this.#outbox("document")).map((i) => [i.clientId, i]));
    return rows.map((r) => {
      const q = queue.get(r.client_id);
      return {
        clientId: r.client_id,
        taskId: r.task_id,
        fileUri: r.file_uri,
        note: r.note,
        createdAt: r.created_at,
        state: q ? (q.state === "failed" ? "failed" : "queued") : "submitted",
        error: q?.lastError ?? null,
        attempts: q?.attempts ?? 0,
        server: r.server ? (JSON.parse(r.server) as FieldDocument) : null,
      };
    });
  }

  /** Updates the server's reading of documents this phone sent (status may change after review). */
  async mergeServerDocuments(docs: FieldDocument[]) {
    for (const d of docs) await this.db.runAsync("UPDATE documents SET server = ? WHERE client_id = ?", JSON.stringify(d), d.clientId);
  }

  // ---- the outbox, as the sync engine sees it ---------------------------------------------------

  /** The oldest item in a lane still to send, failed items excluded (they never block the rest). */
  async head(lane: Lane): Promise<OutboxItem | null> {
    const r = await this.db.getFirstAsync<OutboxRow>(
      "SELECT * FROM outbox WHERE kind = ? AND state = 'pending' ORDER BY seq LIMIT 1",
      lane,
    );
    return r ? toItem(r) : null;
  }

  async sent(item: OutboxItem, document?: FieldDocument) {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync("DELETE FROM outbox WHERE seq = ?", item.seq);
      if (document) await this.db.runAsync("UPDATE documents SET server = ? WHERE client_id = ?", JSON.stringify(document), item.clientId);
    });
  }

  async retryLater(item: OutboxItem, nextAttemptAt: number, error: string) {
    await this.db.runAsync(
      "UPDATE outbox SET attempts = attempts + 1, next_attempt_at = ?, last_error = ? WHERE seq = ?",
      nextAttemptAt,
      error,
      item.seq,
    );
  }

  async giveUp(item: OutboxItem, error: string, code: string | null) {
    await this.db.runAsync(
      "UPDATE outbox SET state = 'failed', attempts = attempts + 1, last_error = ?, error_code = ? WHERE seq = ?",
      error,
      code,
      item.seq,
    );
  }

  /** The driver acknowledged a failed item. Returns the photo to delete, if it was a document. */
  async dismiss(clientId: string): Promise<string | null> {
    const doc = await this.db.getFirstAsync<{ file_uri: string }>("SELECT file_uri FROM documents WHERE client_id = ?", clientId);
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync("DELETE FROM outbox WHERE client_id = ? AND state = 'failed'", clientId);
      if (doc) await this.db.runAsync("DELETE FROM documents WHERE client_id = ?", clientId);
    });
    return doc?.file_uri ?? null;
  }

  /** Makes every waiting item due now: "Sync now" should not wait out a backoff. */
  async retryNow() {
    await this.db.runAsync("UPDATE outbox SET next_attempt_at = 0 WHERE state = 'pending'");
  }

  async counts(): Promise<{ pending: number; failed: number; nextAttemptAt: number | null }> {
    const r = await this.db.getFirstAsync<{ pending: number; failed: number; next: number | null }>(
      `SELECT sum(state = 'pending') AS pending, sum(state = 'failed') AS failed,
              min(CASE WHEN state = 'pending' THEN next_attempt_at END) AS next FROM outbox`,
    );
    return { pending: r?.pending ?? 0, failed: r?.failed ?? 0, nextAttemptAt: r?.next ?? null };
  }

  async getMeta(key: string): Promise<string | null> {
    return (await this.db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = ?", key))?.value ?? null;
  }

  async setMeta(key: string, value: string) {
    await this.db.runAsync("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  }

  /** Signing out on a shared phone: forget the route and documents. Returns photo files to delete. */
  async clear(): Promise<string[]> {
    const files = (await this.db.getAllAsync<{ file_uri: string }>("SELECT file_uri FROM documents")).map((r) => r.file_uri);
    await this.db.withTransactionAsync(async () => {
      await this.db.execAsync("DELETE FROM tasks; DELETE FROM outbox; DELETE FROM documents; DELETE FROM meta;");
    });
    return files;
  }

  async #outbox(lane: Lane): Promise<OutboxItem[]> {
    return (await this.db.getAllAsync<OutboxRow>("SELECT * FROM outbox WHERE kind = ? ORDER BY seq", lane)).map(toItem);
  }
}

function view(task: FieldTask, events: OutboxItem[]): TaskView {
  const mine = events.filter((e) => e.taskId === task.id);
  const latest = mine.at(-1);
  const pending = mine.filter((e) => e.state === "pending").at(-1);
  if (latest?.state === "failed") {
    // The server refused the update (say, the shipment was cancelled): show its state, and why.
    return { ...task, displayState: task.state, sync: "failed", syncError: latest.lastError, local: null };
  }
  if (pending) {
    const p = pending.payload as EventPayload;
    return { ...task, displayState: RESULT_OF[p.type], sync: "pending", syncError: null, local: { clientId: pending.clientId, type: p.type, occurredAt: p.occurredAt } };
  }
  // Accepted by the BFF but ShipPulse applies events asynchronously: trust the accepted update meanwhile.
  const displayState = task.state === "open" && task.recorded ? RESULT_OF[task.recorded.type] : task.state;
  return { ...task, displayState, sync: "synced", syncError: null, local: null };
}
