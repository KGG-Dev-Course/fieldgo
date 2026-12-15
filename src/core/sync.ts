import { ApiError, type FieldApi } from "./api";
import type { FieldTask } from "./contracts";
import type { DocumentPayload, EventPayload, Lane, LocalStore, OutboxItem } from "./store";

export type SyncResult = {
  /** ok: talked to the server. offline: no connection, nothing tried. signed_out: the session ended. */
  status: "ok" | "offline" | "signed_out";
  pushed: number;
  rejected: { clientId: string; message: string; code: string | null }[];
  /** Stops that appeared on the route since the last sync (empty on the first sync after sign-in). */
  newTasks: FieldTask[];
  /** Set when the push went fine but refreshing the route did not (say, the server is restarting). */
  pullError: string | null;
};

export type SyncOptions = {
  /** Connectivity as the OS reports it. A "connected" phone may still have no route to the server. */
  isOnline: () => Promise<boolean>;
  now?: () => number;
  random?: () => number;
};

const BASE_DELAY_MS = 2_000;
const MAX_DELAY_MS = 5 * 60_000;

/** Exponential backoff with ±20% jitter, so a fleet of phones coming back online does not retry in step. */
export function backoff(attempts: number, random: () => number = Math.random): number {
  const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1));
  return Math.round(delay * (0.8 + 0.4 * random()));
}

/**
 * Sends what the driver recorded, then refreshes the route.
 *
 * Status updates and photos go in two lanes, each strictly in the order they were recorded: a large photo
 * on a weak signal must not hold back "Delivered". Within a lane, a temporary failure (no signal, server
 * busy) stops the lane and schedules a retry, so a later update never overtakes an earlier one. A request
 * the server refuses outright is marked failed with its reason and does not block what follows. Every
 * request carries the clientId generated when the driver tapped the button, so resending after a lost
 * response is harmless.
 */
export class SyncEngine {
  #running: Promise<SyncResult> | null = null;
  readonly #now: () => number;
  readonly #random: () => number;

  constructor(
    private readonly store: LocalStore,
    private readonly api: FieldApi,
    private readonly opts: SyncOptions,
  ) {
    this.#now = opts.now ?? Date.now;
    this.#random = opts.random ?? Math.random;
  }

  /** Runs a sync, or joins the one already running. */
  run(): Promise<SyncResult> {
    this.#running ??= this.#run().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #run(): Promise<SyncResult> {
    const result: SyncResult = { status: "ok", pushed: 0, rejected: [], newTasks: [], pullError: null };
    if (!(await this.opts.isOnline())) return { ...result, status: "offline" };

    for (const lane of ["event", "document"] as const) {
      const stop = await this.#flush(lane, result);
      if (stop === "auth") return { ...result, status: "signed_out" };
      if (stop === "offline") return { ...result, status: "offline" };
    }

    try {
      const firstSync = (await this.store.getMeta("last_sync_at")) === null;
      const { tasks } = await this.api.tasks();
      const added = await this.store.replaceTasks(tasks);
      result.newTasks = firstSync ? [] : added.filter((t) => t.state === "open");
      await this.store.setMeta("last_sync_at", new Date(this.#now()).toISOString());
    } catch (e) {
      if (e instanceof ApiError && e.kind === "auth") return { ...result, status: "signed_out" };
      if (e instanceof ApiError && e.kind === "offline") return { ...result, status: "offline" };
      result.pullError = (e as Error).message;
      return result;
    }
    try {
      await this.store.mergeServerDocuments(await this.api.documents());
    } catch {
      // Document statuses are a nice-to-have; the next sync tries again.
    }
    return result;
  }

  async #flush(lane: Lane, result: SyncResult): Promise<"done" | "auth" | "offline"> {
    for (;;) {
      const item = await this.store.head(lane);
      if (!item) return "done";
      if (item.nextAttemptAt > this.#now()) return "done"; // backing off; the items behind it wait too
      try {
        await this.#send(item);
        result.pushed++;
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError("retry", (e as Error).message);
        if (err.kind === "auth") return "auth";
        if (err.kind === "rejected") {
          await this.store.giveUp(item, err.message, err.code ?? null);
          result.rejected.push({ clientId: item.clientId, message: err.message, code: err.code ?? null });
          continue;
        }
        await this.store.retryLater(item, this.#now() + backoff(item.attempts + 1, this.#random), err.message);
        return err.kind === "offline" ? "offline" : "done";
      }
    }
  }

  async #send(item: OutboxItem) {
    if (item.kind === "event") {
      const p = item.payload as EventPayload;
      await this.api.recordEvent(item.taskId!, { clientId: item.clientId, type: p.type, occurredAt: p.occurredAt, ...(p.note ? { note: p.note } : {}) });
      await this.store.sent(item);
    } else {
      const p = item.payload as DocumentPayload;
      const doc = await this.api.uploadDocument({ clientId: item.clientId, taskId: item.taskId, note: p.note, photoUri: p.fileUri });
      await this.store.sent(item, doc);
    }
  }
}
