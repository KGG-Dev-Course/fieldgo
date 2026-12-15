import type { z } from "zod";
import {
  fieldDocument,
  fieldEventResult,
  fieldTaskList,
  mobileSession,
  problem,
  type FieldDocument,
  type FieldEventType,
  type MobileSession,
} from "./contracts";

/**
 * Why a call failed decides what the sync queue does with it:
 * - offline: no answer at all (no signal, server down, timeout). Retry later, keep order.
 * - retry: the server answered but may succeed later (5xx, 429, 408). Retry later, keep order.
 * - auth: the session ended. Stop and ask the driver to sign in; keep the queue.
 * - rejected: the server will never accept this request as it is (other 4xx). Give up on this item,
 *   show the reason, and carry on with the rest.
 */
export type FailureKind = "offline" | "retry" | "auth" | "rejected";

export class ApiError extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Builds the multipart body for a photo. Platform-specific: React Native and Node attach files differently. */
export type PhotoBody = (photo: { uri: string; name: string; type: string }, fields: Record<string, string>) => Promise<FormData> | FormData;

export class FieldApi {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn: Fetch,
    private readonly photoBody: PhotoBody,
    private readonly getToken: () => string | null,
    private readonly timeoutMs = 15_000,
  ) {}

  signIn(email: string, password: string): Promise<MobileSession> {
    return this.#call("POST", "/session", mobileSession, { json: { email, password }, anonymous: true });
  }

  tasks() {
    return this.#call("GET", "/tasks", fieldTaskList);
  }

  recordEvent(taskId: string, body: { clientId: string; type: FieldEventType; occurredAt: string; note?: string }) {
    return this.#call("POST", `/tasks/${encodeURIComponent(taskId)}/events`, fieldEventResult, { json: body });
  }

  async uploadDocument(input: { clientId: string; taskId: string | null; note: string | null; photoUri: string }): Promise<FieldDocument> {
    const fields: Record<string, string> = { clientId: input.clientId };
    if (input.taskId) fields.taskId = input.taskId;
    if (input.note) fields.note = input.note;
    const form = await this.photoBody({ uri: input.photoUri, name: `${input.clientId}.jpg`, type: "image/jpeg" }, fields);
    // OCR on the server takes a few seconds; uploads on a weak signal take longer still.
    return this.#call("POST", "/documents", fieldDocument, { form, timeoutMs: 60_000 });
  }

  documents() {
    return this.#call("GET", "/documents", fieldDocument.array());
  }

  async registerPushToken(token: string, platform: "android" | "ios") {
    await this.#call("PUT", "/push-token", null, { json: { token, platform } });
  }

  async #call<S extends z.ZodType | null>(
    method: string,
    path: string,
    schema: S,
    opts: { json?: unknown; form?: FormData; anonymous?: boolean; timeoutMs?: number } = {},
  ): Promise<S extends z.ZodType ? z.infer<S> : void> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (opts.json !== undefined) headers["content-type"] = "application/json";
    if (!opts.anonymous) {
      const token = this.getToken();
      if (!token) throw new ApiError("auth", "Not signed in");
      headers.authorization = `Bearer ${token}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}/mobile/v1${path}`, {
        method,
        headers,
        body: opts.form ?? (opts.json !== undefined ? JSON.stringify(opts.json) : undefined),
        signal: controller.signal,
      });
    } catch (e) {
      throw new ApiError("offline", `No connection to the server (${(e as Error).message})`);
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const body = problem.safeParse(await res.json().catch(() => ({})));
      const title = body.success ? body.data.title : undefined;
      const code = body.success ? body.data.code : undefined;
      throw new ApiError(classify(res.status, opts.anonymous), title ?? `The server answered ${res.status}`, res.status, code);
    }
    if (schema === null || res.status === 204) return undefined as never;
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) throw new ApiError("retry", "The server's answer was not in the expected format");
    return parsed.data as never;
  }
}

export function classify(status: number, anonymous = false): FailureKind {
  if (status === 401 && !anonymous) return "auth";
  if (status === 408 || status === 429 || status >= 500) return "retry";
  return "rejected";
}
