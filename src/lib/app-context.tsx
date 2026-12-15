import * as Crypto from "expo-crypto";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { ApiError, FieldApi } from "@/core/api";
import type { FieldEventType, MobileSession } from "@/core/contracts";
import { migrate } from "@/core/db";
import { LocalStore, type DocumentView, type TaskView } from "@/core/store";
import { SyncEngine, type SyncResult } from "@/core/sync";
import { notifyNewStops, registerForPush, setUpNotifications } from "./notifications";
import { API_URL, appFetch, deletePhoto, isOnline, loadSession, onNetworkChange, openDb, photoBody, saveSession, takePhoto } from "./platform";

const SYNC_EVERY_MS = 30_000;

/** One signed-in driver per app: the token the API client sends lives here, outside React. */
const auth: { session: MobileSession | null } = { session: null };
const api = new FieldApi(API_URL, appFetch, photoBody, () => auth.session?.accessToken ?? null);

export type SyncStatus = {
  online: boolean;
  syncing: boolean;
  pending: number;
  failed: number;
  lastSyncAt: string | null;
  lastResult: SyncResult["status"] | null;
  pullError: string | null;
};

type App = {
  ready: boolean;
  session: MobileSession | null;
  tasks: TaskView[];
  documents: DocumentView[];
  sync: SyncStatus;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  record(taskId: string, type: FieldEventType, note?: string): Promise<void>;
  capture(source: "camera" | "library", taskId: string | null, note: string | null): Promise<boolean>;
  syncNow(): Promise<void>;
  dismiss(clientId: string): Promise<void>;
};

const Ctx = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(Ctx);
  if (!app) throw new Error("useApp outside AppProvider");
  return app;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<MobileSession | null>(null);
  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [documents, setDocuments] = useState<DocumentView[]>([]);
  const [sync, setSync] = useState<SyncStatus>({ online: true, syncing: false, pending: 0, failed: 0, lastSyncAt: null, lastResult: null, pullError: null });

  const storeRef = useRef<LocalStore | null>(null);
  const engineRef = useRef<SyncEngine | null>(null);

  /** Re-reads what the screens show from the local database. */
  const refresh = useCallback(async () => {
    const store = storeRef.current;
    if (!store) return;
    const [t, d, c, last] = await Promise.all([store.tasks(), store.documents(), store.counts(), store.getMeta("last_sync_at")]);
    setTasks(t);
    setDocuments(d);
    setSync((s) => ({ ...s, pending: c.pending, failed: c.failed, lastSyncAt: last }));
  }, []);

  const endSession = useCallback(async () => {
    auth.session = null;
    setSession(null);
    await saveSession(null);
  }, []);

  const runSync = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || !auth.session) return;
    setSync((s) => ({ ...s, syncing: true }));
    try {
      const result = await engine.run();
      setSync((s) => ({ ...s, online: result.status !== "offline", lastResult: result.status, pullError: result.pullError }));
      if (result.status === "signed_out") await endSession(); // the queue is kept for after sign-in
      if (result.newTasks.length) await notifyNewStops(result.newTasks).catch(() => undefined);
    } finally {
      setSync((s) => ({ ...s, syncing: false }));
      await refresh();
    }
  }, [endSession, refresh]);

  // Open the database and the saved session once.
  useEffect(() => {
    void (async () => {
      const db = await openDb();
      await migrate(db);
      const store = new LocalStore(db);
      storeRef.current = store;
      engineRef.current = new SyncEngine(store, api, { isOnline });
      const saved = await loadSession();
      auth.session = saved;
      setSession(saved);
      await refresh();
      setReady(true);
    })();
  }, [refresh]);

  // Sync triggers while signed in: now, every 30 s, when the connection returns, when the app comes back.
  useEffect(() => {
    if (!session || !ready) return;
    void runSync();
    void setUpNotifications()
      .then((ok) => (ok ? registerForPush(api) : undefined))
      .catch(() => undefined);
    const timer = setInterval(() => void runSync(), SYNC_EVERY_MS);
    const offNet = onNetworkChange((online) => {
      setSync((s) => ({ ...s, online }));
      if (online) void storeRef.current?.retryNow().then(runSync);
    });
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") void runSync();
    });
    return () => {
      clearInterval(timer);
      offNet();
      appState.remove();
    };
  }, [session, ready, runSync]);

  const value: App = {
    ready,
    session,
    tasks,
    documents,
    sync,
    async signIn(email, password) {
      try {
        const s = await api.signIn(email.trim(), password);
        await saveSession(s);
        auth.session = s;
        setSession(s);
      } catch (e) {
        if (__DEV__) console.warn("sign-in failed:", API_URL, (e as Error).message);
        if (e instanceof ApiError && e.kind === "offline") throw new Error("Can't reach the office server. Check your connection and try again.");
        if (e instanceof ApiError && e.code === "locked") throw new Error(e.message);
        if (e instanceof ApiError && e.status === 401) throw new Error("That email and password don't match a driver account.");
        throw e;
      }
    },
    async signOut() {
      const files = (await storeRef.current?.clear()) ?? [];
      files.forEach(deletePhoto);
      await endSession();
      await refresh();
    },
    async record(taskId, type, note) {
      await storeRef.current!.recordEvent(taskId, Crypto.randomUUID(), { type, occurredAt: new Date().toISOString(), ...(note ? { note } : {}) });
      await refresh();
      void runSync();
    },
    async capture(source, taskId, note) {
      const clientId = Crypto.randomUUID();
      const uri = await takePhoto(source, clientId);
      if (!uri) return false;
      await storeRef.current!.addDocument({ clientId, taskId, fileUri: uri, note });
      await refresh();
      void runSync();
      return true;
    },
    async syncNow() {
      await storeRef.current?.retryNow();
      await runSync();
    },
    async dismiss(clientId) {
      const file = await storeRef.current?.dismiss(clientId);
      if (file) deletePhoto(file);
      await refresh();
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
