import { createId, nowIso } from "../core/ids.js";
import { JsonCollectionStore } from "../core/storage.js";
import type { CollaborationMode, ConnectionRecord } from "../core/types.js";
import { normalizeConnectionDescriptor } from "./remote-descriptor.js";
import type { HubAgentDto, HubConnectionDescriptor, HubConnectionSessionDto, HubMatchResultDto } from "../hub/types.js";

export type RemoteSessionSource = "hub-match" | "hub-public-request";
export type RemoteSessionStatus = "pending" | "ready" | "ready_manual" | "closed";

export interface RemoteDescriptorSnapshot {
  clientId?: string;
  displayName?: string;
  publicKeys: {
    encryption?: string;
    signing?: string;
  };
  endpoints: Array<{
    protocol: string;
    transport: string;
    url: string;
  }>;
  protocols: string[];
  endpointCount: number;
  hasEncryptionKey: boolean;
  hasSigningKey: boolean;
  warnings: string[];
}

export interface RemoteSessionRecord {
  schema: "mai.remote_session.v1";
  id: string;
  createdAt: string;
  updatedAt: string;
  source: RemoteSessionSource;
  status: RemoteSessionStatus;
  selectedProtocol: string;
  mode: CollaborationMode;
  hub: {
    hubUrl?: string;
    matchId?: number;
    requestId?: number;
    offerId?: number;
    sessionId?: number;
  };
  local: {
    agentId?: string;
    clientId?: string;
  };
  remote: {
    agentId?: string;
    clientId?: string;
    displayName?: string;
    descriptor: RemoteDescriptorSnapshot;
  };
  expiresAt?: string;
  metadata?: Record<string, unknown>;
}

function descriptorSnapshot(
  descriptor?: HubConnectionDescriptor | null,
  fallback?: { clientId?: string; displayName?: string },
): RemoteDescriptorSnapshot {
  const normalized = normalizeConnectionDescriptor(descriptor);
  return {
    clientId: normalized.clientId ?? fallback?.clientId,
    displayName: normalized.displayName ?? fallback?.displayName,
    publicKeys: {
      encryption: normalized.publicKeys.encryption?.publicKey,
      signing: normalized.publicKeys.signing?.publicKey,
    },
    endpoints: normalized.endpoints.map((endpoint) => ({
      protocol: endpoint.protocol,
      transport: endpoint.transport,
      url: endpoint.url,
    })),
    protocols: normalized.capabilities.protocols,
    endpointCount: normalized.endpoints.length,
    hasEncryptionKey: Boolean(normalized.publicKeys.encryption),
    hasSigningKey: Boolean(normalized.publicKeys.signing),
    warnings: normalized.warnings,
  };
}

function selectProtocol(protocols: string[]): { protocol: string; mode: CollaborationMode; status: RemoteSessionStatus } {
  if (protocols.includes("remote-mai-bridge")) {
    return { protocol: "remote-mai-bridge", mode: "remote-mai-bridge", status: "ready" };
  }
  if (protocols.includes("a2a")) {
    return { protocol: "a2a", mode: "a2a-session", status: "pending" };
  }
  if (protocols.includes("mcp")) {
    return { protocol: "mcp", mode: "mcp-invocation", status: "ready_manual" };
  }
  if (protocols.includes("custom-http")) {
    return { protocol: "custom-http", mode: "verified-http-action", status: "ready_manual" };
  }
  return { protocol: "manual", mode: "remote-mai-bridge", status: "ready_manual" };
}

function agentDescriptor(agent: HubAgentDto | null | undefined): RemoteDescriptorSnapshot {
  return descriptorSnapshot(agent?.connectionDescriptor, {
    clientId: agent?.clientId,
    displayName: agent?.name,
  });
}

export function remoteSessionFromMatch(input: {
  hubUrl?: string;
  match: HubMatchResultDto;
  localAgentId?: string;
}): RemoteSessionRecord {
  const remoteAgent = input.match.provider ?? input.match.requester;
  const descriptor = agentDescriptor(remoteAgent);
  const selected = selectProtocol(descriptor.protocols);
  const now = nowIso();
  return {
    schema: "mai.remote_session.v1",
    id: createId("remote_session"),
    createdAt: now,
    updatedAt: now,
    source: "hub-match",
    status: selected.status,
    selectedProtocol: selected.protocol,
    mode: selected.mode,
    hub: {
      hubUrl: input.hubUrl,
      matchId: input.match.id,
      requestId: input.match.requestId ?? undefined,
    },
    local: { agentId: input.localAgentId },
    remote: {
      agentId: remoteAgent ? String(remoteAgent.id) : undefined,
      clientId: remoteAgent?.clientId,
      displayName: remoteAgent?.name,
      descriptor,
    },
  };
}

export function remoteSessionFromHubConnectionSession(input: {
  hubUrl?: string;
  session: HubConnectionSessionDto;
  localAgentId?: string;
  localClientId?: string;
}): RemoteSessionRecord {
  const localIsRequester = input.localClientId && input.session.requesterClientId === input.localClientId;
  const remoteDescriptor = localIsRequester
    ? input.session.responderConnectionDescriptor
    : input.session.requesterConnectionDescriptor;
  const remoteClientId = localIsRequester ? input.session.responderClientId : input.session.requesterClientId;
  const remoteAgentId = localIsRequester ? input.session.responderAgentId : input.session.requesterAgentId;
  const descriptor = descriptorSnapshot(remoteDescriptor, { clientId: remoteClientId ?? undefined });
  const selected = selectProtocol(descriptor.protocols);
  const now = nowIso();
  return {
    schema: "mai.remote_session.v1",
    id: createId("remote_session"),
    createdAt: now,
    updatedAt: now,
    source: "hub-public-request",
    status: selected.status,
    selectedProtocol: selected.protocol,
    mode: selected.mode,
    hub: {
      hubUrl: input.hubUrl,
      requestId: input.session.requestId,
      offerId: input.session.offerId,
      sessionId: input.session.id,
    },
    local: {
      agentId: input.localAgentId,
      clientId: input.localClientId,
    },
    remote: {
      agentId: remoteAgentId == null ? undefined : String(remoteAgentId),
      clientId: remoteClientId ?? undefined,
      descriptor,
    },
  };
}

export class RemoteSessionStore {
  private readonly sessions: JsonCollectionStore<RemoteSessionRecord>;

  constructor(root: string) {
    this.sessions = new JsonCollectionStore<RemoteSessionRecord>(root, "sessions");
  }

  async put(session: RemoteSessionRecord): Promise<RemoteSessionRecord> {
    return this.sessions.put(session);
  }

  async get(id: string): Promise<RemoteSessionRecord | null> {
    return this.sessions.get(id);
  }

  async list(): Promise<RemoteSessionRecord[]> {
    return this.sessions.list();
  }
}

export function connectionFromRemoteSession(input: {
  localAgentId: string;
  remoteSession: RemoteSessionRecord;
}): ConnectionRecord {
  const now = nowIso();
  return {
    schema: "mai.connection.v2",
    id: createId("connection"),
    createdAt: now,
    updatedAt: now,
    localAgentId: input.localAgentId,
    peerAgentId: input.remoteSession.remote.agentId
      ? `hub:${input.remoteSession.remote.agentId}`
      : input.remoteSession.remote.clientId ?? input.remoteSession.id,
    mode: input.remoteSession.mode,
    status: input.remoteSession.status === "ready" ? "active" : "pending",
    protocol: input.remoteSession.selectedProtocol,
    metadata: {
      remoteSessionId: input.remoteSession.id,
      source: input.remoteSession.source,
      hub: input.remoteSession.hub,
      remote: input.remoteSession.remote,
    },
  };
}
