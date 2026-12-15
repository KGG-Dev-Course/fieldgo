import { z } from "zod";

/**
 * The ClientHub mobile API (/mobile/v1), as this app relies on it. The server's copy lives in
 * clienthub/packages/contracts/src/field.ts; the integration test runs this app's sync engine against
 * the real BFF, so the two cannot drift apart unnoticed.
 */

export const fieldUser = z.object({ id: z.string(), email: z.string(), name: z.string(), depot: z.string() });
export type FieldUser = z.infer<typeof fieldUser>;

export const mobileSession = z.object({ accessToken: z.string(), expiresAt: z.string(), user: fieldUser });
export type MobileSession = z.infer<typeof mobileSession>;

export const fieldEventType = z.enum(["PICKED_UP", "DELIVERED", "DELIVERY_ATTEMPT_FAILED"]);
export type FieldEventType = z.infer<typeof fieldEventType>;

export const fieldTask = z.object({
  id: z.string(),
  kind: z.enum(["pickup", "delivery"]),
  sequence: z.number(),
  shipmentId: z.string(),
  trackingNumber: z.string(),
  reference: z.string().nullable(),
  customerName: z.string(),
  place: z.string(),
  otherEnd: z.string(),
  serviceLevel: z.string(),
  weightKg: z.number(),
  promisedBy: z.string(),
  shipmentStatus: z.string(),
  state: z.enum(["open", "done", "attempted", "cancelled"]),
  recorded: z.object({ type: fieldEventType, acceptedAt: z.string() }).nullable(),
  assignedAt: z.string(),
});
export type FieldTask = z.infer<typeof fieldTask>;

export const fieldTaskList = z.object({ tasks: z.array(fieldTask), serverTime: z.string() });

export const fieldEventResult = z.object({ clientId: z.string(), taskId: z.string(), type: fieldEventType, acceptedAt: z.string() });

export const fieldDocument = z.object({
  clientId: z.string(),
  taskId: z.string().nullable(),
  ticketId: z.string(),
  status: z.enum(["routed", "needs_review", "rejected"]),
  requestType: z.string(),
  summary: z.string(),
  amount: z.number().nullable(),
  currency: z.string().nullable(),
  vendor: z.string().nullable(),
  team: z.string().nullable(),
  issues: z.array(z.string()),
  submittedAt: z.string(),
});
export type FieldDocument = z.infer<typeof fieldDocument>;

/** RFC 9457 problem details, with the BFF's machine-readable code. */
export const problem = z.object({ title: z.string().optional(), status: z.number().optional(), code: z.string().optional() });

export const ACTION_LABELS: Record<FieldEventType, string> = {
  PICKED_UP: "Picked up",
  DELIVERED: "Delivered",
  DELIVERY_ATTEMPT_FAILED: "Delivery attempt failed",
};

export const REQUEST_TYPE_LABELS: Record<string, string> = {
  invoice: "Invoice",
  purchase_request: "Purchase request",
  access_request: "Access request",
  it_support: "IT support",
  hr_question: "HR question",
  other: "Other document",
};
