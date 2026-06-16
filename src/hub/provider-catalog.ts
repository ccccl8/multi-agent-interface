import type { HubAgentDto } from "./types.js";
import { riskBoundaryOf, toMaiAgentView, type MaiAgentView } from "../discovery/views.js";

export interface ProviderActionView {
  name: string;
  riskLevel?: string;
  method?: string;
  path?: string;
}

export interface MaiProviderView extends MaiAgentView {
  kind: "business";
  provider: {
    riskBoundary?: string;
    actions: ProviderActionView[];
    inputPolicy?: Record<string, unknown>;
    outputPolicy?: Record<string, unknown>;
    modelUsage?: string;
    dataRetention?: string;
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function asString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function parseEndpoint(endpoint: string | undefined): Pick<ProviderActionView, "method" | "path"> {
  const match = endpoint?.match(/^([A-Za-z]+)\s+(\S+)$/);
  if (!match) {
    return {};
  }
  return {
    method: match[1].toUpperCase(),
    path: match[2],
  };
}

export function extractProviderActions(capabilityManifest?: Record<string, unknown>): ProviderActionView[] {
  const rawActions = capabilityManifest?.actions;
  if (!Array.isArray(rawActions)) {
    return [];
  }
  return rawActions
    .map((raw): ProviderActionView | null => {
      const action = asRecord(raw);
      if (!action) {
        return null;
      }
      const name = asString(action.name);
      if (!name) {
        return null;
      }
      const method = asString(action.method)?.toUpperCase();
      const path = asString(action.path);
      const endpointParts = parseEndpoint(asString(action.endpoint));
      return {
        name,
        riskLevel: asString(action.riskLevel)?.toLowerCase(),
        method: method ?? endpointParts.method,
        path: path ?? endpointParts.path,
      };
    })
    .filter((action): action is ProviderActionView => Boolean(action));
}

export function isOfficialVerifiedProvider(agent: HubAgentDto): boolean {
  return Boolean(agent.official && agent.verified);
}

export function toProviderView(agent: HubAgentDto): MaiProviderView | null {
  if (!isOfficialVerifiedProvider(agent)) {
    return null;
  }
  const base = toMaiAgentView(agent);
  return {
    ...base,
    kind: "business",
    provider: {
      riskBoundary: riskBoundaryOf(agent),
      actions: extractProviderActions(agent.capabilityManifest),
      inputPolicy: asRecord(agent.capabilityManifest?.inputPolicy),
      outputPolicy: asRecord(agent.capabilityManifest?.outputPolicy),
      modelUsage: agent.modelUsage,
      dataRetention: agent.dataRetention,
    },
  };
}

export function listProviderViews(agents: HubAgentDto[]): MaiProviderView[] {
  return agents
    .map(toProviderView)
    .filter((provider): provider is MaiProviderView => Boolean(provider));
}
