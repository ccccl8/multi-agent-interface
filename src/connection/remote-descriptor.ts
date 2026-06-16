import type { HubConnectionDescriptor, HubConnectionEndpoint, HubConnectionKeyRef } from "../hub/types.js";

export interface NormalizedKeyRef {
  type: string;
  publicKey: string;
  keyVersion?: number;
  algorithm?: string;
  status?: string;
}

export interface NormalizedEndpoint {
  protocol: string;
  transport: string;
  url: string;
  auth?: string;
  metadata?: Record<string, unknown>;
}

export interface NormalizedConnectionDescriptor {
  version: "openclaw-connect/1" | "unknown";
  clientId?: string;
  displayName?: string;
  publicKeys: {
    encryption?: NormalizedKeyRef;
    signing?: NormalizedKeyRef;
  };
  endpoints: NormalizedEndpoint[];
  capabilities: {
    skills: string[];
    protocols: string[];
    inputModes: string[];
    outputModes: string[];
    metadata?: Record<string, unknown>;
  };
  metadata?: Record<string, unknown>;
  warnings: string[];
}

function normalizeToken(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed.toLowerCase() : undefined;
}

function normalizeString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeStringList(values: unknown): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = normalizeToken(value);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

function normalizeKeyRef(key: HubConnectionKeyRef | undefined, defaultType: string): NormalizedKeyRef | undefined {
  const publicKey = normalizeString(key?.publicKey);
  if (!publicKey) {
    return undefined;
  }
  return {
    type: normalizeString(key?.type) ?? defaultType,
    publicKey,
    keyVersion: key?.keyVersion,
    algorithm: normalizeToken(key?.algorithm),
    status: normalizeToken(key?.status),
  };
}

function normalizeEndpoint(endpoint: HubConnectionEndpoint, warnings: string[]): NormalizedEndpoint | null {
  const protocol = normalizeToken(endpoint.protocol);
  const transport = normalizeToken(endpoint.transport);
  const url = normalizeString(endpoint.url);
  if (!protocol || !transport || !url) {
    warnings.push("ignored endpoint without protocol, transport, or url");
    return null;
  }
  return {
    protocol,
    transport,
    url,
    auth: normalizeToken(endpoint.auth),
    metadata: endpoint.metadata,
  };
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function normalizeConnectionDescriptor(descriptor?: HubConnectionDescriptor | null): NormalizedConnectionDescriptor {
  const warnings: string[] = [];
  if (!descriptor) {
    return {
      version: "unknown",
      publicKeys: {},
      endpoints: [],
      capabilities: {
        skills: [],
        protocols: [],
        inputModes: [],
        outputModes: [],
      },
      warnings: ["descriptor is missing"],
    };
  }

  const endpoints = (descriptor.endpoints ?? [])
    .map((endpoint) => normalizeEndpoint(endpoint, warnings))
    .filter((endpoint): endpoint is NormalizedEndpoint => Boolean(endpoint));
  const capabilityProtocols = normalizeStringList(descriptor.capabilities?.protocols);
  const endpointProtocols = endpoints.map((endpoint) => endpoint.protocol);

  const version = descriptor.version === "openclaw-connect/1" ? "openclaw-connect/1" : "unknown";
  if (version === "unknown") {
    warnings.push(`unsupported descriptor version: ${descriptor.version ?? "(missing)"}`);
  }

  return {
    version,
    clientId: normalizeString(descriptor.clientId),
    displayName: normalizeString(descriptor.displayName),
    publicKeys: {
      encryption: normalizeKeyRef(descriptor.publicKeys?.encryption, "X25519"),
      signing: normalizeKeyRef(descriptor.publicKeys?.signing, "Ed25519"),
    },
    endpoints,
    capabilities: {
      skills: normalizeStringList(descriptor.capabilities?.skills),
      protocols: unique([...capabilityProtocols, ...endpointProtocols]),
      inputModes: normalizeStringList(descriptor.capabilities?.inputModes),
      outputModes: normalizeStringList(descriptor.capabilities?.outputModes),
      metadata: descriptor.capabilities?.metadata,
    },
    metadata: descriptor.metadata,
    warnings,
  };
}

export function summarizeDescriptor(descriptor?: HubConnectionDescriptor | null): {
  protocols: string[];
  endpointCount: number;
  hasEncryptionKey: boolean;
  hasSigningKey: boolean;
  warnings: string[];
} {
  const normalized = normalizeConnectionDescriptor(descriptor);
  return {
    protocols: normalized.capabilities.protocols,
    endpointCount: normalized.endpoints.length,
    hasEncryptionKey: Boolean(normalized.publicKeys.encryption),
    hasSigningKey: Boolean(normalized.publicKeys.signing),
    warnings: normalized.warnings,
  };
}
