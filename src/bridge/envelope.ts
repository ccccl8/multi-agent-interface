import { createHash } from "node:crypto";
import { createId, nowIso } from "../core/ids.js";
import { JsonCollectionStore } from "../core/storage.js";
import type { MaiRecord } from "../core/types.js";

export type RemoteEnvelopeType =
  | "message.ask"
  | "message.reply"
  | "share.deliver"
  | "share.ack";

export interface RemoteEnvelopeRecord extends MaiRecord {
  schema: "mai.remote_envelope.v1";
  type: RemoteEnvelopeType;
  direction: "outbound" | "inbound";
  connectionId: string;
  sessionId?: string;
  threadId?: string;
  messageId?: string;
  fromAgentId?: string;
  toAgentId?: string;
  contentHash: string;
  payload: Record<string, unknown>;
  auth?: Record<string, unknown>;
}

export interface BuildRemoteEnvelopeInput {
  type: RemoteEnvelopeType;
  direction?: "outbound" | "inbound";
  connectionId: string;
  sessionId?: string;
  threadId?: string;
  messageId?: string;
  fromAgentId?: string;
  toAgentId?: string;
  payload: Record<string, unknown>;
}

const FORBIDDEN_KEY_RE = /(credential|password|secret|payment|card|authorization|cookie|private[_-]?key|audit|memory|file[_-]?content|file[_-]?body)/i;
const FORBIDDEN_ACTION_RE = /(read.*file|file.*read|read.*audit|read.*memory|approve|provider.*action|payment|purchase|booking|credential)/i;

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function scanPayload(value: unknown, path: string[] = []): string[] {
  const violations: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((entry, index) => violations.push(...scanPayload(entry, [...path, String(index)])));
    return violations;
  }
  if (!value || typeof value !== "object") {
    if (typeof value === "string" && FORBIDDEN_ACTION_RE.test(value)) {
      violations.push(`${path.join(".") || "(root)"} contains a forbidden remote action request`);
    }
    return violations;
  }
  for (const [key, entry] of Object.entries(value)) {
    const nextPath = [...path, key];
    if (FORBIDDEN_KEY_RE.test(key)) {
      violations.push(`${nextPath.join(".")} is not allowed in remote envelope payload`);
    }
    violations.push(...scanPayload(entry, nextPath));
  }
  return violations;
}

export function assertSafeEnvelopePayload(payload: Record<string, unknown>): void {
  const violations = scanPayload(payload);
  if (violations.length > 0) {
    throw new Error(`Unsafe remote envelope payload: ${violations.join("; ")}`);
  }
}

export function buildRemoteEnvelope(input: BuildRemoteEnvelopeInput): RemoteEnvelopeRecord {
  assertSafeEnvelopePayload(input.payload);
  const now = nowIso();
  const contentHash = `sha256:${createHash("sha256").update(stableJson(input.payload)).digest("hex")}`;
  return {
    schema: "mai.remote_envelope.v1",
    id: createId("remote_envelope"),
    createdAt: now,
    updatedAt: now,
    type: input.type,
    direction: input.direction ?? "outbound",
    connectionId: input.connectionId,
    sessionId: input.sessionId,
    threadId: input.threadId,
    messageId: input.messageId,
    fromAgentId: input.fromAgentId,
    toAgentId: input.toAgentId,
    contentHash,
    payload: input.payload,
  };
}

export class RemoteEnvelopeStore {
  private readonly envelopes: JsonCollectionStore<RemoteEnvelopeRecord>;

  constructor(root: string) {
    this.envelopes = new JsonCollectionStore<RemoteEnvelopeRecord>(root, "remote-envelopes");
  }

  async put(envelope: RemoteEnvelopeRecord): Promise<RemoteEnvelopeRecord> {
    return this.envelopes.put(envelope);
  }

  async get(id: string): Promise<RemoteEnvelopeRecord | null> {
    return this.envelopes.get(id);
  }

  async list(): Promise<RemoteEnvelopeRecord[]> {
    return this.envelopes.list();
  }
}
