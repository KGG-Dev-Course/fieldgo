import { beforeEach, describe, expect, it } from "vitest";
import { FieldApi, classify } from "../src/core/api";
import type { FieldTask } from "../src/core/contracts";
import { migrate } from "../src/core/db";
import { LocalStore } from "../src/core/store";
import { SyncEngine, backoff } from "../src/core/sync";
import { nodeDb } from "./node-db";

// ---- a scripted server ------------------------------------------------------------------------------

type Failure = { status: number; code?: string; title?: string } | "network" | "lost-response";

function task(id: string, over: Partial<FieldTask> = {}): FieldTask {
  return {
    id, kind: "delivery", sequence: Number(id.replace(/\D/g, "")) || 1, shipmentId: "00000000-0000-4000-8000-000000000001",
    trackingNumber: "SP1000000001", reference: null, customerName: "Redwood Analytics LLC", place: "Austin, TX",
    otherEnd: "Columbus, OH", serviceLevel: "STANDARD", weightKg: 2.5, promisedBy: "2026-12-16",
    shipmentStatus: "OUT_FOR_DELIVERY", state: "open", recorded: null, assignedAt: "2026-12-15T08:00:00Z", ...over,
  };
}

class FakeServer {
  tasks: FieldTask[] = [task("T1"), task("T2"), task("T3")];
  /** Every write the server applied, in arrival order. A replay of a known clientId is not applied twice. */
  applied: Array<{ clientId: string; path: string }> = [];
  requests: string[] = [];
  failNext: Failure[] = [];
  failFor = new Map<string, Failure>();

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname.replace("/mobile/v1", "");
    const method = init?.method ?? "GET";
    this.requests.push(`${method} ${path}`);
    const scripted = this.failNext.shift() ?? this.failFor.get(path);
    if (scripted === "network") throw new TypeError("Network request failed");
    if (scripted && scripted !== "lost-response") {
      return Response.json({ title: scripted.title ?? "nope", status: scripted.status, code: scripted.code }, { status: scripted.status });
    }
    let response: Response;
    if (method === "GET" && path === "/tasks") {
      response = Response.json({ tasks: this.tasks, serverTime: new Date().toISOString() });
    } else if (method === "GET" && path === "/documents") {
      response = Response.json([]);
    } else if (method === "POST" && path.endsWith("/events")) {
      const body = JSON.parse(String(init!.body));
      this.#apply(body.clientId, path);
      response = Response.json({ clientId: body.clientId, taskId: path.split("/")[2], type: body.type, acceptedAt: new Date().toISOString() }, { status: 201 });
    } else if (method === "POST" && path === "/documents") {
      const form = init!.body as FormData;
      const clientId = String(form.get("clientId"));
      this.#apply(clientId, path);
      response = Response.json({
        clientId, taskId: form.get("taskId") ?? null, ticketId: "INT-1", status: "routed", requestType: "invoice",
        summary: "Invoice", amount: 10, currency: "USD", vendor: "V", team: "Finance", issues: [], submittedAt: new Date().toISOString(),
      }, { status: 201 });
    } else {
      response = new Response(null, { status: 404 });
    }
    // The server did the work, but the phone never hears back (signal lost mid-response).
    if (scripted === "lost-response") throw new TypeError("Network request failed");
    return response;
  };

  #apply(clientId: string, path: string) {
    if (!this.applied.some((a) => a.clientId === clientId)) this.applied.push({ clientId, path });
  }
}

// ---- harness ---------------------------------------------------------------------------------------

let server: FakeServer;
let store: LocalStore;
let engine: SyncEngine;
let online: boolean;
let clock: number;
let ids: number;

const id = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;
const record = (taskId: string, type: "DELIVERED" | "DELIVERY_ATTEMPT_FAILED" | "PICKED_UP" = "DELIVERED") =>
  store.recordEvent(taskId, id(), { type, occurredAt: new Date(clock).toISOString() });

beforeEach(async () => {
  server = new FakeServer();
  const db = nodeDb();
  await migrate(db);
  store = new LocalStore(db, () => new Date(clock));
  online = true;
  clock = Date.parse("2026-12-15T10:00:00Z");
  ids = 0;
  const api = new FieldApi("http://bff.test", server.fetch, (photo, fields) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append("photo", new Blob([photo.uri], { type: photo.type }), photo.name);
    return form;
  }, () => "token");
  engine = new SyncEngine(store, api, { isOnline: async () => online, now: () => clock, random: () => 0.5 });
  await engine.run(); // first sync: route cached
  server.requests = [];
});

describe("working offline", () => {
  it("keeps everything on the phone while offline and shows it as done, waiting to sync", async () => {
    online = false;
    await record("T1");
    await record("T2", "DELIVERY_ATTEMPT_FAILED");
    expect((await engine.run()).status).toBe("offline");
    expect(server.requests).toEqual([]);

    const [t1, t2, t3] = await store.tasks();
    expect(t1).toMatchObject({ displayState: "done", sync: "pending", local: { type: "DELIVERED" } });
    expect(t2).toMatchObject({ displayState: "attempted", sync: "pending" });
    expect(t3).toMatchObject({ displayState: "open", sync: "synced" });
    expect(await store.counts()).toMatchObject({ pending: 2, failed: 0 });
  });

  it("sends in the order the driver recorded, once back online", async () => {
    online = false;
    const a = await record("T2");
    const b = await record("T1");
    const c = await record("T3", "DELIVERY_ATTEMPT_FAILED");
    online = true;
    const result = await engine.run();
    expect(result).toMatchObject({ status: "ok", pushed: 3, rejected: [] });
    expect(server.applied.map((x) => x.clientId)).toEqual([a, b, c]);
    expect(await store.counts()).toMatchObject({ pending: 0 });
  });

  it("a double tap records one update", async () => {
    const first = await record("T1");
    const second = await record("T1");
    expect(second).toBe(first);
    expect(await store.counts()).toMatchObject({ pending: 1 });
  });
});

describe("unreliable connections", () => {
  it("a server error stops the lane and retries later with backoff, keeping order", async () => {
    const a = await record("T1");
    const b = await record("T2");
    server.failNext = [{ status: 503 }];
    expect(await engine.run()).toMatchObject({ status: "ok", pushed: 0 });
    expect(server.applied).toEqual([]); // b did not overtake a

    clock += 1_000; // not yet: first retry waits 2 s (±20%)
    await engine.run();
    expect(server.applied).toEqual([]);

    clock += 2_000;
    expect(await engine.run()).toMatchObject({ pushed: 2 });
    expect(server.applied.map((x) => x.clientId)).toEqual([a, b]);
  });

  it("a response lost on the way back is resent with the same id, and the server applies it once", async () => {
    const a = await record("T1");
    server.failNext = ["lost-response"];
    expect((await engine.run()).status).toBe("offline");
    expect(await store.counts()).toMatchObject({ pending: 1 });

    clock += 10_000;
    expect(await engine.run()).toMatchObject({ status: "ok", pushed: 1 });
    expect(server.applied).toEqual([{ clientId: a, path: "/tasks/T1/events" }]);
    expect(server.requests.filter((r) => r.startsWith("POST"))).toHaveLength(2);
  });

  it("an update the server refuses is marked failed with its reason and does not block the rest", async () => {
    await record("T1");
    const b = await record("T2");
    server.failNext = [{ status: 409, code: "shipment_cancelled", title: "This shipment was cancelled. Nothing to do here." }];
    const result = await engine.run();
    expect(result.rejected).toEqual([{ clientId: expect.any(String), message: "This shipment was cancelled. Nothing to do here.", code: "shipment_cancelled" }]);
    expect(server.applied.map((x) => x.clientId)).toEqual([b]);

    const t1 = (await store.tasks())[0]!;
    expect(t1).toMatchObject({ displayState: "open", sync: "failed", syncError: "This shipment was cancelled. Nothing to do here." });
    expect(await store.counts()).toMatchObject({ pending: 0, failed: 1 });
  });

  it("an ended session stops syncing but keeps the queue for after sign-in", async () => {
    await record("T1");
    server.failNext = [{ status: 401, code: "signed_out" }];
    expect((await engine.run()).status).toBe("signed_out");
    expect(await store.counts()).toMatchObject({ pending: 1, failed: 0 });
  });

  it("photos and status updates travel in separate lanes", async () => {
    await store.addDocument({ clientId: id(), taskId: "T1", fileUri: "file:///photos/a.jpg", note: null });
    const delivered = await record("T1");
    server.failFor.set("/documents", { status: 503 });
    await engine.run();
    expect(server.applied.map((x) => x.clientId)).toEqual([delivered]);
    expect((await store.documents())[0]).toMatchObject({ state: "queued", attempts: 1 });

    server.failFor.clear();
    clock += 5_000;
    await engine.run();
    const [doc] = await store.documents();
    expect(doc).toMatchObject({ state: "submitted", server: { ticketId: "INT-1", status: "routed" } });
  });

  it("two sync triggers at once make one round of requests", async () => {
    await record("T1");
    await Promise.all([engine.run(), engine.run(), engine.run()]);
    expect(server.requests.filter((r) => r.startsWith("POST"))).toHaveLength(1);
  });
});

describe("the route", () => {
  it("reports stops added since the last sync, not the ones loaded at sign-in", async () => {
    server.tasks = [...server.tasks, task("T4"), task("T5", { state: "cancelled" })];
    const result = await engine.run();
    expect(result.newTasks.map((t) => t.id)).toEqual(["T4"]);
    expect((await engine.run()).newTasks).toEqual([]);
  });

  it("trusts an update the server accepted while ShipPulse is still applying it", async () => {
    server.tasks[0] = task("T1", { state: "open", recorded: { type: "DELIVERED", acceptedAt: "2026-12-15T10:00:01Z" } });
    await engine.run();
    expect((await store.tasks())[0]).toMatchObject({ state: "open", displayState: "done", sync: "synced" });
  });

  it("signing out forgets the route and returns the photos to delete", async () => {
    await store.addDocument({ clientId: id(), taskId: null, fileUri: "file:///photos/b.jpg", note: "receipt" });
    expect(await store.clear()).toEqual(["file:///photos/b.jpg"]);
    expect(await store.tasks()).toEqual([]);
    expect(await store.getMeta("last_sync_at")).toBeNull();
  });
});

describe("pure parts", () => {
  it("backs off exponentially with jitter and a 5-minute cap", () => {
    expect(backoff(1, () => 0.5)).toBe(2_000);
    expect(backoff(2, () => 0.5)).toBe(4_000);
    expect(backoff(4, () => 0)).toBe(12_800);
    expect(backoff(4, () => 1)).toBe(19_200);
    expect(backoff(30, () => 0.5)).toBe(300_000);
  });

  it("classifies failures by what the queue should do", () => {
    expect([401, 408, 429, 500, 503, 400, 404, 409, 413, 422].map((s) => classify(s))).toEqual(
      ["auth", "retry", "retry", "retry", "retry", "rejected", "rejected", "rejected", "rejected", "rejected"],
    );
    expect(classify(401, true)).toBe("rejected"); // a wrong password at sign-in is not an ended session
  });

  it("migrations run once", async () => {
    const db = nodeDb();
    await migrate(db);
    await migrate(db);
    expect(await db.getFirstAsync("PRAGMA user_version")).toEqual({ user_version: 1 });
  });
});
