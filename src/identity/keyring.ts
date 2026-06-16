import { generateKeyPairSync, sign as signData } from "node:crypto";
import { rootPath } from "../core/paths.js";
import { readJsonFile, writeJsonFile } from "../core/storage.js";
import { clientIdFromPublicKey } from "./client-id.js";

export interface HubIdentityKeyPair {
  publicKey: string;
  privateKey: string;
  algorithm: "Ed25519" | "X25519";
}

export interface HubIdentityRecord {
  schema: "mai.hub_identity.v1";
  clientId: string;
  signing: HubIdentityKeyPair;
  encryption: HubIdentityKeyPair;
  createdAt: string;
  updatedAt: string;
}

export interface PublicHubIdentity {
  schema: "mai.hub_identity.public.v1";
  clientId: string;
  signingPublicKey: string;
  signingAlgorithm: "Ed25519";
  encryptionPublicKey: string;
  encryptionAlgorithm: "X25519";
}

function nowIso(): string {
  return new Date().toISOString();
}

function keyPath(root: string): string {
  return rootPath(root, "identity", "hub-identity.json");
}

function createSigningKeyPair(): HubIdentityKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKey, privateKey, algorithm: "Ed25519" };
}

function createEncryptionKeyPair(): HubIdentityKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("x25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKey, privateKey, algorithm: "X25519" };
}

function toPublicIdentity(identity: HubIdentityRecord): PublicHubIdentity {
  return {
    schema: "mai.hub_identity.public.v1",
    clientId: identity.clientId,
    signingPublicKey: identity.signing.publicKey,
    signingAlgorithm: "Ed25519",
    encryptionPublicKey: identity.encryption.publicKey,
    encryptionAlgorithm: "X25519",
  };
}

export class HubIdentityStore {
  constructor(private readonly root: string) {}

  async loadOrCreate(): Promise<HubIdentityRecord> {
    const existing = await readJsonFile<HubIdentityRecord | null>(keyPath(this.root), null);
    if (existing) {
      return existing;
    }

    const signing = createSigningKeyPair();
    const encryption = createEncryptionKeyPair();
    const now = nowIso();
    const identity: HubIdentityRecord = {
      schema: "mai.hub_identity.v1",
      clientId: clientIdFromPublicKey(signing.publicKey),
      signing,
      encryption,
      createdAt: now,
      updatedAt: now,
    };
    await writeJsonFile(this.root, keyPath(this.root), identity);
    return identity;
  }

  async publicIdentity(): Promise<PublicHubIdentity> {
    return toPublicIdentity(await this.loadOrCreate());
  }

  async signChallenge(challenge: string): Promise<string> {
    const identity = await this.loadOrCreate();
    return signData(null, Buffer.from(challenge, "utf8"), identity.signing.privateKey).toString("base64url");
  }
}

export function publicHubIdentity(identity: HubIdentityRecord): PublicHubIdentity {
  return toPublicIdentity(identity);
}
