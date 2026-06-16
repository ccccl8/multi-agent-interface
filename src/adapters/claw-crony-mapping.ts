import { summarizeDescriptor, normalizeConnectionDescriptor } from "../connection/remote-descriptor.js";
import type { NormalizedConnectionDescriptor } from "../connection/remote-descriptor.js";
import type { MaiAgentView } from "../discovery/views.js";
import type { HubConnectionDescriptor } from "../hub/types.js";

export interface ClawCronyAgentLike {
  id?: string | number;
  agentId?: string | number;
  clientId?: string;
  name?: string;
  displayName?: string;
  description?: string;
  skills?: string[];
  capabilities?: string[];
  official?: boolean;
  verified?: boolean;
  operatorName?: string;
  status?: string;
  presenceStatus?: string;
  connectionDescriptor?: HubConnectionDescriptor | null;
  capabilityManifest?: Record<string, unknown>;
  riskBoundary?: string;
  documentationUrl?: string;
  sourceRepoUrl?: string;
  privacyPolicyUrl?: string;
}

function cleanString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function stableRemoteId(agent: ClawCronyAgentLike): string {
  const id = agent.agentId ?? agent.id ?? agent.clientId ?? agent.displayName ?? agent.name ?? "unknown";
  return `claw-crony:${String(id)}`;
}

function skillsOf(agent: ClawCronyAgentLike): string[] {
  return agent.skills?.length ? agent.skills : agent.capabilities ?? [];
}

export function mapClawCronyDescriptor(
  descriptor?: HubConnectionDescriptor | null,
): NormalizedConnectionDescriptor {
  return normalizeConnectionDescriptor(descriptor);
}

export function mapClawCronyAgentToMaiView(agent: ClawCronyAgentLike): MaiAgentView {
  const descriptor = summarizeDescriptor(agent.connectionDescriptor);
  const official = Boolean(agent.official);
  const verified = Boolean(agent.verified);
  return {
    id: stableRemoteId(agent),
    source: "hub",
    displayName: cleanString(agent.displayName) ?? cleanString(agent.name) ?? "Unknown claw-crony agent",
    description: cleanString(agent.description),
    skills: skillsOf(agent),
    kind: official || verified ? "business" : "remote",
    trust: {
      official,
      verified,
      operatorName: cleanString(agent.operatorName),
    },
    status: cleanString(agent.status),
    presenceStatus: cleanString(agent.presenceStatus),
    clientId: cleanString(agent.clientId),
    protocols: descriptor.protocols,
    endpointCount: descriptor.endpointCount,
    hasEncryptionKey: descriptor.hasEncryptionKey,
    hasSigningKey: descriptor.hasSigningKey,
    riskBoundary: cleanString(agent.riskBoundary),
    documentationUrl: cleanString(agent.documentationUrl),
    sourceRepoUrl: cleanString(agent.sourceRepoUrl),
    privacyPolicyUrl: cleanString(agent.privacyPolicyUrl),
    capabilityManifest: agent.capabilityManifest,
    descriptorWarnings: descriptor.warnings,
  };
}
