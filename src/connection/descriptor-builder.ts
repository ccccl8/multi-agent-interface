import type { AgentRecord } from "../core/types.js";
import type { PublicHubIdentity } from "../identity/keyring.js";
import type { HubConnectionDescriptor, HubConnectionEndpoint } from "../hub/types.js";

export type DeclarativeProtocol = "remote-mai-bridge" | "a2a" | "mcp" | "custom-http";

export interface BuildConnectionDescriptorInput {
  agent: Pick<AgentRecord, "displayName" | "description" | "capabilities">;
  identity: PublicHubIdentity;
  protocols?: DeclarativeProtocol[];
  endpoints?: HubConnectionEndpoint[];
  inputModes?: string[];
  outputModes?: string[];
  metadata?: Record<string, unknown>;
  expiresAt?: string;
}

const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set([
  "remote-mai-bridge",
  "a2a",
  "mcp",
  "custom-http",
]);

function cleanString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const clean = cleanString(value);
    if (!clean || seen.has(clean)) {
      continue;
    }
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

function normalizeEndpoint(endpoint: HubConnectionEndpoint): HubConnectionEndpoint | null {
  const protocol = cleanString(endpoint.protocol);
  const transport = cleanString(endpoint.transport);
  const url = cleanString(endpoint.url);
  if (!protocol || !transport || !url || !ALLOWED_PROTOCOLS.has(protocol)) {
    return null;
  }
  return {
    protocol,
    transport,
    url,
    auth: cleanString(endpoint.auth),
    metadata: endpoint.metadata,
  };
}

export function buildConnectionDescriptor(input: BuildConnectionDescriptorInput): HubConnectionDescriptor {
  const endpoints = (input.endpoints ?? [])
    .map(normalizeEndpoint)
    .filter((endpoint): endpoint is HubConnectionEndpoint => Boolean(endpoint));
  const endpointProtocols = endpoints
    .map((endpoint) => endpoint.protocol)
    .filter((protocol): protocol is string => Boolean(protocol));
  const protocols = unique([
    ...(input.protocols ?? []).filter((protocol) => ALLOWED_PROTOCOLS.has(protocol)),
    ...endpointProtocols,
  ]);

  return {
    version: "openclaw-connect/1",
    clientId: input.identity.clientId,
    displayName: input.agent.displayName,
    publicKeys: {
      encryption: {
        type: "X25519",
        publicKey: input.identity.encryptionPublicKey,
        algorithm: input.identity.encryptionAlgorithm,
        status: "active",
      },
      signing: {
        type: "Ed25519",
        publicKey: input.identity.signingPublicKey,
        algorithm: input.identity.signingAlgorithm,
        status: "active",
      },
    },
    endpoints,
    capabilities: {
      skills: unique(input.agent.capabilities),
      protocols,
      inputModes: unique(input.inputModes ?? ["text"]),
      outputModes: unique(input.outputModes ?? ["text"]),
      metadata: input.metadata,
    },
    metadata: {
      description: input.agent.description,
      ...input.metadata,
    },
    expiresAt: input.expiresAt,
  };
}
