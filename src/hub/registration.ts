import { rootPath } from "../core/paths.js";
import { readJsonFile, writeJsonFile } from "../core/storage.js";
import type { AgentRecord } from "../core/types.js";
import type { HubConnectionDescriptor, HubCreateAgentPayload } from "./types.js";
import type { PublicHubIdentity } from "../identity/keyring.js";

export interface HubRegistrationRecord {
  schema: "mai.hub_registration.v1";
  hubUrl: string;
  agentId: number;
  clientId: string;
  publicKey: string;
  keyVersion: number;
  signingPublicKey?: string;
  signingKeyVersion?: number;
  signingAlgorithm?: "ed25519";
  name: string;
  description?: string;
  skills: string[];
  connectionDescriptor?: HubConnectionDescriptor;
  registeredAt: string;
  updatedAt: string;
}

export interface BuildHubRegistrationPayloadInput {
  agent: AgentRecord;
  identity: PublicHubIdentity;
  descriptor: HubConnectionDescriptor;
  clientVersion?: string;
  username?: string;
  email?: string;
}

function registrationPath(root: string): string {
  return rootPath(root, "identity", "hub-registration.json");
}

function nowIso(): string {
  return new Date().toISOString();
}

export class HubRegistrationStore {
  constructor(private readonly root: string) {}

  async read(): Promise<HubRegistrationRecord | null> {
    return readJsonFile<HubRegistrationRecord | null>(registrationPath(this.root), null);
  }

  async write(record: HubRegistrationRecord): Promise<HubRegistrationRecord> {
    await writeJsonFile(this.root, registrationPath(this.root), record);
    return record;
  }
}

export function buildHubRegistrationPayload(input: BuildHubRegistrationPayloadInput): HubCreateAgentPayload {
  return {
    name: input.agent.displayName,
    description: input.agent.description,
    skills: input.agent.capabilities,
    clientId: input.identity.clientId,
    publicKey: input.identity.encryptionPublicKey,
    keyVersion: 1,
    signingPublicKey: input.identity.signingPublicKey,
    signingKeyVersion: 1,
    signingAlgorithm: "ed25519",
    clientVersion: input.clientVersion ?? "multi-agent-interface/0.1.0",
    username: input.username,
    email: input.email,
    connectionDescriptor: input.descriptor,
  };
}

export function buildHubRegistrationRecord(input: {
  hubUrl: string;
  agentId: number;
  payload: HubCreateAgentPayload;
}): HubRegistrationRecord {
  const now = nowIso();
  return {
    schema: "mai.hub_registration.v1",
    hubUrl: input.hubUrl.replace(/\/+$/, ""),
    agentId: input.agentId,
    clientId: input.payload.clientId,
    publicKey: input.payload.publicKey,
    keyVersion: input.payload.keyVersion ?? 1,
    signingPublicKey: input.payload.signingPublicKey,
    signingKeyVersion: input.payload.signingKeyVersion,
    signingAlgorithm: input.payload.signingAlgorithm,
    name: input.payload.name,
    description: input.payload.description,
    skills: input.payload.skills,
    connectionDescriptor: input.payload.connectionDescriptor,
    registeredAt: now,
    updatedAt: now,
  };
}
