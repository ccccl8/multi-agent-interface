import { createHash, randomBytes, sign as signData, verify as verifyData } from "node:crypto";
import type { HubIdentityRecord } from "../identity/keyring.js";

export interface A2aHandshakePayload {
  schema: "mai.handshake.v1";
  sessionId: string;
  connectionId: string;
  fromAgentId: string;
  toAgentId: string;
  supportedProtocols: string[];
  selectedProtocol: "a2a-session" | "remote-mai-bridge";
  endpoint?: string;
  tokenRef?: string;
  expiresAt: string;
  createdAt: string;
  nonce: string;
}

export interface SignedA2aHandshakePayload {
  schema: "mai.signed_handshake.v1";
  payload: A2aHandshakePayload;
  signingPublicKey: string;
  algorithm: "Ed25519";
  signature: string;
  payloadHash: string;
}

export interface BuildA2aHandshakePayloadInput {
  sessionId: string;
  connectionId: string;
  fromAgentId: string;
  toAgentId: string;
  supportedProtocols?: string[];
  selectedProtocol?: "a2a-session" | "remote-mai-bridge";
  endpoint?: string;
  tokenRef?: string;
  expiresAt: string;
  createdAt?: string;
  nonce?: string;
}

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

export function handshakePayloadHash(payload: A2aHandshakePayload): string {
  return `sha256:${createHash("sha256").update(stableJson(payload)).digest("hex")}`;
}

export function buildA2aHandshakePayload(input: BuildA2aHandshakePayloadInput): A2aHandshakePayload {
  return {
    schema: "mai.handshake.v1",
    sessionId: input.sessionId,
    connectionId: input.connectionId,
    fromAgentId: input.fromAgentId,
    toAgentId: input.toAgentId,
    supportedProtocols: input.supportedProtocols ?? ["a2a-session", "remote-mai-bridge"],
    selectedProtocol: input.selectedProtocol ?? "a2a-session",
    endpoint: input.endpoint,
    tokenRef: input.tokenRef,
    expiresAt: input.expiresAt,
    createdAt: input.createdAt ?? new Date().toISOString(),
    nonce: input.nonce ?? randomBytes(16).toString("base64url"),
  };
}

export function validateA2aHandshakePayload(payload: A2aHandshakePayload): void {
  if (payload.schema !== "mai.handshake.v1") {
    throw new Error("invalid handshake schema");
  }
  for (const [key, value] of Object.entries({
    sessionId: payload.sessionId,
    connectionId: payload.connectionId,
    fromAgentId: payload.fromAgentId,
    toAgentId: payload.toAgentId,
    expiresAt: payload.expiresAt,
    createdAt: payload.createdAt,
    nonce: payload.nonce,
  })) {
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`${key} is required`);
    }
  }
  if (payload.selectedProtocol !== "a2a-session" && payload.selectedProtocol !== "remote-mai-bridge") {
    throw new Error("unsupported selectedProtocol");
  }
}

export function signA2aHandshakePayload(
  payload: A2aHandshakePayload,
  identity: HubIdentityRecord,
): SignedA2aHandshakePayload {
  validateA2aHandshakePayload(payload);
  const serialized = stableJson(payload);
  return {
    schema: "mai.signed_handshake.v1",
    payload,
    signingPublicKey: identity.signing.publicKey,
    algorithm: "Ed25519",
    signature: signData(null, Buffer.from(serialized, "utf8"), identity.signing.privateKey).toString("base64url"),
    payloadHash: handshakePayloadHash(payload),
  };
}

export function verifyA2aHandshakePayload(signed: SignedA2aHandshakePayload): boolean {
  if (signed.schema !== "mai.signed_handshake.v1" || signed.algorithm !== "Ed25519") {
    return false;
  }
  if (signed.payloadHash !== handshakePayloadHash(signed.payload)) {
    return false;
  }
  return verifyData(
    null,
    Buffer.from(stableJson(signed.payload), "utf8"),
    signed.signingPublicKey,
    Buffer.from(signed.signature, "base64url"),
  );
}
