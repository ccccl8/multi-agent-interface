import { createHash } from "node:crypto";
import { createId, nowIso } from "../core/ids.js";
import type { MaiRecord } from "../core/types.js";

export interface A2aSessionTokenRecord extends MaiRecord {
  schema: "mai.a2a_session_token.v1";
  connectionId: string;
  sessionId: string;
  tokenRef: string;
  tokenHash: string;
  status: "pending" | "active" | "expired" | "revoked";
  expiresAt: string;
}

export function tokenHash(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

export function createA2aSessionTokenRecord(input: {
  connectionId: string;
  sessionId: string;
  tokenRef?: string;
  token: string;
  expiresAt: string;
  status?: "pending" | "active" | "expired" | "revoked";
}): A2aSessionTokenRecord {
  const now = nowIso();
  return {
    schema: "mai.a2a_session_token.v1",
    id: createId("a2a_token"),
    createdAt: now,
    updatedAt: now,
    connectionId: input.connectionId,
    sessionId: input.sessionId,
    tokenRef: input.tokenRef ?? createId("token_ref"),
    tokenHash: tokenHash(input.token),
    status: input.status ?? "pending",
    expiresAt: input.expiresAt,
  };
}
