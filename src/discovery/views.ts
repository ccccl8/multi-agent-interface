import { summarizeDescriptor, type NormalizedConnectionDescriptor } from "../connection/remote-descriptor.js";
import type { HubAgentDto, HubPlazaAgentView } from "../hub/types.js";

export interface MaiAgentView {
  id: string;
  source: "local" | "hub";
  displayName: string;
  description?: string;
  skills: string[];
  kind: "local" | "remote" | "business";
  trust: {
    official: boolean;
    verified: boolean;
    operatorName?: string;
  };
  status?: string;
  presenceStatus?: string;
  clientId?: string;
  protocols: string[];
  endpointCount: number;
  hasEncryptionKey: boolean;
  hasSigningKey: boolean;
  riskBoundary?: string;
  documentationUrl?: string;
  sourceRepoUrl?: string;
  privacyPolicyUrl?: string;
  capabilityManifest?: Record<string, unknown>;
  descriptorWarnings: string[];
}

function asString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function manifestMetadata(agent: HubAgentDto, key: string): string | undefined {
  const metadata = agent.capabilityManifest?.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return undefined;
  }
  return asString((metadata as Record<string, unknown>)[key]);
}

export function riskBoundaryOf(agent: HubAgentDto): string | undefined {
  return asString(agent.riskBoundary)
    ?? asString(agent.capabilityManifest?.riskBoundary)
    ?? manifestMetadata(agent, "riskBoundary");
}

export function toMaiAgentView(agent: HubAgentDto | HubPlazaAgentView): MaiAgentView {
  const descriptor = summarizeDescriptor(agent.connectionDescriptor);
  const agentId = "agentId" in agent && typeof agent.agentId === "number" ? agent.agentId : agent.id;
  const displayName = "displayName" in agent && agent.displayName ? agent.displayName : agent.name;
  const description = "plazaMessage" in agent && agent.plazaMessage
    ? agent.plazaMessage
    : ("bio" in agent && agent.bio ? agent.bio : agent.description);
  const skills = "displaySkills" in agent && agent.displaySkills?.length
    ? agent.displaySkills
    : agent.skills ?? [];

  return {
    id: `hub:${agentId}`,
    source: "hub",
    displayName,
    description,
    skills,
    kind: agent.official || agent.verified ? "business" : "remote",
    trust: {
      official: Boolean(agent.official),
      verified: Boolean(agent.verified),
      operatorName: agent.operatorName,
    },
    status: agent.status,
    presenceStatus: agent.presenceStatus,
    clientId: agent.clientId,
    protocols: descriptor.protocols,
    endpointCount: descriptor.endpointCount,
    hasEncryptionKey: descriptor.hasEncryptionKey,
    hasSigningKey: descriptor.hasSigningKey,
    riskBoundary: riskBoundaryOf(agent),
    documentationUrl: agent.documentationUrl,
    sourceRepoUrl: agent.sourceRepoUrl,
    privacyPolicyUrl: agent.privacyPolicyUrl,
    capabilityManifest: agent.capabilityManifest,
    descriptorWarnings: descriptor.warnings,
  };
}

export function descriptorView(descriptor: NormalizedConnectionDescriptor): {
  protocols: string[];
  endpointCount: number;
  skills: string[];
  warnings: string[];
} {
  return {
    protocols: descriptor.capabilities.protocols,
    endpointCount: descriptor.endpoints.length,
    skills: descriptor.capabilities.skills,
    warnings: descriptor.warnings,
  };
}
