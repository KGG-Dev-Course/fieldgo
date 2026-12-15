/**
 * The app's sync engine and SQL against the real ClientHub BFF (demo data), over HTTP.
 * Needs the BFF built: `npm run build` in ../clienthub. Skipped if it is not there.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiError, FieldApi, type PhotoBody } from "../src/core/api";
import { migrate } from "../src/core/db";
import { LocalStore } from "../src/core/store";
import { SyncEngine } from "../src/core/sync";
import { nodeDb } from "./node-db";

const CLIENTHUB = resolve(__dirname, "../../clienthub");
const SERVER = resolve(CLIENTHUB, "bff/dist/server.js");
const PHOTO = resolve(__dirname, "../../intakeflow/tests/fixtures/invoice-photo.png");
const PORT = 4217;
const BASE = `http://127.0.0.1:${PORT}`;
const WEB_SECRET = "integration-web-secret-integration-web-0000";

const nodePhotoBody: PhotoBody = (photo, fields) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append("photo", new Blob([readFileSync(new URL(photo.uri))], { type: photo.type }), photo.name);
  return form;
};

describe.skipIf(!existsSync(SERVER))("FieldGo against the ClientHub BFF", () => {
  let bff: ChildProcess;
  let token: string | null = null;
  let down = false;
  const fetchFn = (url: string, init?: RequestInit) => (down ? Promise.reject(new TypeError("Network request failed")) : fetch(url, init));
  const api = new FieldApi(BASE, fetchFn, nodePhotoBody, () => token);
  let store: LocalStore;
  let engine: SyncEngine;

  beforeAll(async () => {
    bff = spawn(process.execPath, [SERVER], {
      cwd: resolve(CLIENTHUB, "bff"),
      env: {
        ...process.env, PORT: String(PORT), DATA_SOURCE: "demo", DB_PATH: ":memory:", DEMO_TICK_MS: "60000",
        BFF_JWT_SECRET: WEB_SECRET, MOBILE_JWT_SECRET: "integration-mobile-secret-integration-0000", NODE_ENV: "test",
      },
      stdio: "ignore",
    });
    for (let i = 0; i < 100; i++) {
      if (await fetch(`${BASE}/health`).then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const db = nodeDb();
    await migrate(db);
    store = new LocalStore(db);
    engine = new SyncEngine(store, api, { isOnline: async () => true });
  }, 20_000);

  afterAll(() => {
    bff?.kill();
  });

  it("signs in and loads the day's route", async () => {
    await expect(api.signIn("driver@clienthub.example", "wrong")).rejects.toMatchObject({ kind: "rejected", status: 401, code: "bad_credentials" });
    const session = await api.signIn("driver@clienthub.example", "demo-driver");
    token = session.accessToken;
    expect(session.user.name).toBe("Marco Diaz");

    // The route is dispatched when the BFF starts; give it a moment.
    for (let i = 0; i < 20 && (await store.tasks()).length === 0; i++) {
      await engine.run();
      if ((await store.tasks()).length === 0) await new Promise((r) => setTimeout(r, 100));
    }
    const tasks = await store.tasks();
    expect(tasks.filter((t) => t.kind === "pickup")).toHaveLength(3);
    expect(tasks.filter((t) => t.kind === "delivery")).toHaveLength(6);
    expect(tasks.every((t) => t.displayState === "open" && t.sync === "synced")).toBe(true);
  });

  it("records stops with no connection, then syncs them and the server agrees", async () => {
    const tasks = await store.tasks();
    const pickup = tasks.find((t) => t.kind === "pickup")!;
    const [d1, d2] = tasks.filter((t) => t.kind === "delivery");
    down = true;
    await store.recordEvent(pickup.id, randomUUID(), { type: "PICKED_UP", occurredAt: new Date(Date.now() - 120_000).toISOString() });
    await store.recordEvent(d1!.id, randomUUID(), { type: "DELIVERED", occurredAt: new Date(Date.now() - 60_000).toISOString(), note: "Signed by J. Park" });
    await store.recordEvent(d2!.id, randomUUID(), { type: "DELIVERY_ATTEMPT_FAILED", occurredAt: new Date().toISOString(), note: "No one home" });
    expect((await engine.run()).status).toBe("offline");
    expect(await store.counts()).toMatchObject({ pending: 3 });

    down = false;
    await store.retryNow();
    expect(await engine.run()).toMatchObject({ status: "ok", pushed: 3, rejected: [] });

    const after = new Map((await store.tasks()).map((t) => [t.id, t]));
    expect(after.get(pickup.id)).toMatchObject({ shipmentStatus: "PICKED_UP", state: "done", sync: "synced" });
    expect(after.get(d1!.id)).toMatchObject({ shipmentStatus: "DELIVERED", state: "done" });
    expect(after.get(d2!.id)).toMatchObject({ shipmentStatus: "DELIVERY_FAILED", state: "attempted", displayState: "attempted" });
  });

  it("a replayed update is answered from the first one", async () => {
    const delivery = (await store.tasks()).find((t) => t.kind === "delivery" && t.state === "open")!;
    const body = { clientId: randomUUID(), type: "DELIVERED" as const, occurredAt: new Date().toISOString() };
    const first = await api.recordEvent(delivery.id, body);
    const again = await api.recordEvent(delivery.id, body);
    expect(again).toEqual(first);
  });

  it("an update that does not fit the stop is refused and shown, without blocking the queue", async () => {
    const tasks = (await store.tasks()).filter((t) => t.displayState === "open");
    const delivery = tasks.find((t) => t.kind === "delivery")!;
    const pickup = tasks.find((t) => t.kind === "pickup")!;
    await store.recordEvent(delivery.id, randomUUID(), { type: "PICKED_UP", occurredAt: new Date().toISOString() });
    await store.recordEvent(pickup.id, randomUUID(), { type: "PICKED_UP", occurredAt: new Date().toISOString() });
    const result = await engine.run();
    expect(result.rejected).toMatchObject([{ code: "wrong_event_for_task" }]);
    expect(result.pushed).toBe(1);
    expect((await store.task(delivery.id))).toMatchObject({ sync: "failed" });
  });

  it("uploads a photographed document and keeps the server's reading of it", async () => {
    const clientId = randomUUID();
    await store.addDocument({ clientId, taskId: null, fileUri: pathToFileURL(PHOTO).href, note: "Supplier invoice handed over at pickup" });
    await engine.run();
    const [doc] = await store.documents();
    // Demo mode has no OCR: the BFF says so instead of inventing fields.
    expect(doc).toMatchObject({ clientId, state: "submitted", server: { status: "needs_review", requestType: "other" } });
  });

  it("new stops dispatched by the office show up as new on the next sync", async () => {
    const { SignJWT } = await import(pathToFileURL(resolve(CLIENTHUB, "node_modules/jose/dist/webapi/index.js")).href);
    const admin = await new SignJWT({ scope: "user", role: "admin", customerId: null, company: null })
      .setProtectedHeader({ alg: "HS256" }).setIssuer("clienthub-web").setAudience("clienthub-bff").setSubject("u-admin")
      .setIssuedAt().setExpirationTime("2m").sign(new TextEncoder().encode(WEB_SECRET));
    const res = await fetch(`${BASE}/api/admin/dispatch`, {
      method: "POST", headers: { authorization: `Bearer ${admin}`, "content-type": "application/json" }, body: JSON.stringify({ fieldUserId: "f-marco" }),
    });
    expect(res.status).toBe(201);
    const { assigned } = (await res.json()) as { assigned: number };
    expect(assigned).toBeGreaterThan(0);
    const result = await engine.run();
    expect(result.newTasks).toHaveLength(assigned);
  });

  it("an ended session is reported, not retried", async () => {
    token = "not-a-real-token";
    expect((await engine.run()).status).toBe("signed_out");
    await expect(api.tasks()).rejects.toBeInstanceOf(ApiError);
  });
});
