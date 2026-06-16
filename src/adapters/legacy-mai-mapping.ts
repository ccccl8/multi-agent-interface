import type { AgentRecord, CollaborationMode, ConnectionRecord } from "../core/types.js";

export interface LegacyMaiAgentLike {
  id?: string;
  name?: string;
  displayName?: string;
  description?: string;
  capabilities?: string[];
  skills?: string[];
  modes?: string[];
  kind?: string;
  trustLevel?: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface LegacyMaiConnectionLike {
  id?: string;
  localAgentId?: string;
  peerAgentId?: string;
  mode?: string;
  protocol?: string;
  status?: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

const COLLABORATION_MODES: ReadonlySet<string> = new Set([
  "local-records",
  "local-live",
  "a2a-session",
  "remote-mai-bridge",
  "mcp-invocation",
  "verified-http-action",
  "hub-assisted-relay",
]);

function nowIso(): string {
  return new Date().toISOString();
}

function cleanString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
}

function mode(value: unknown): CollaborationMode {
  return typeof value === "string" && COLLABORATION_MODES.has(value) ? value as CollaborationMode : "local-records";
}

function trustLevel(value: unknown): AgentRecord["trustLevel"] {
  return value === "verified" || value === "official" || value === "unknown" || value === "local" ? value : "unknown";
}

function agentKind(value: unknown): AgentRecord["kind"] {
  return value === "remote" || value === "business" || value === "manual" || value === "local" ? value : "manual";
}

function connectionStatus(value: unknown): ConnectionRecord["status"] {
  return value === "active" || value === "blocked" || value === "closed" || value === "pending" ? value : "pending";
}

export function mapLegacyMaiAgentRecord(input: LegacyMaiAgentLike): AgentRecord {
  const now = nowIso();
  return {
    schema: "mai.agent.v2",
    id: cleanString(input.id) ?? `legacy-agent:${cleanString(input.displayName) ?? cleanString(input.name) ?? "unknown"}`,
    createdAt: cleanString(input.createdAt) ?? now,
    updatedAt: cleanString(input.updatedAt) ?? now,
    displayName: cleanString(input.displayName) ?? cleanString(input.name) ?? "Legacy MAI agent",
    description: cleanString(input.description),
    capabilities: stringList(input.capabilities).length ? stringList(input.capabilities) : stringList(input.skills),
    modes: stringList(input.modes).map(mode),
    kind: agentKind(input.kind),
    trustLevel: trustLevel(input.trustLevel),
    metadata: input.metadata,
  };
}

export function mapLegacyMaiConnectionRecord(input: LegacyMaiConnectionLike): ConnectionRecord {
  const now = nowIso();
  return {
    schema: "mai.connection.v2",
    id: cleanString(input.id) ?? "legacy-connection:unknown",
    createdAt: cleanString(input.createdAt) ?? now,
    updatedAt: cleanString(input.updatedAt) ?? now,
    localAgentId: cleanString(input.localAgentId) ?? "unknown-local-agent",
    peerAgentId: cleanString(input.peerAgentId) ?? "unknown-peer-agent",
    mode: mode(input.mode),
    status: connectionStatus(input.status),
    protocol: cleanString(input.protocol) ?? "legacy-mai",
    metadata: input.metadata,
  };
}
