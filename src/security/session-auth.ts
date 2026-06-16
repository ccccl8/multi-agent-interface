import { sign as signData, verify as verifyData } from "node:crypto";
import type { RemoteEnvelopeRecord } from "../bridge/envelope.js";
import type { HubIdentityRecord } from "../identity/keyring.js";

export interface EnvelopeAuthProof {
  schema: "mai.envelope_auth.v1";
  algorithm: "Ed25519";
  signingPublicKey: string;
  signature: string;
  signedAt: string;
  expiresAt: string;
  nonce: string;
}

export type SignedRemoteEnvelope = RemoteEnvelopeRecord & {
  auth?: EnvelopeAuthProof;
};

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([key, entry]) => key !== "auth" && entry !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function envelopeSigningPayload(envelope: SignedRemoteEnvelope): string {
  return stableJson(envelope);
}

export function signRemoteEnvelope(
  envelope: RemoteEnvelopeRecord,
  identity: HubIdentityRecord,
  options: { expiresAt?: string; nonce?: string; signedAt?: string } = {},
): SignedRemoteEnvelope {
  const signedAt = options.signedAt ?? new Date().toISOString();
  const expiresAt = options.expiresAt ?? new Date(Date.now() + 5 * 60_000).toISOString();
  const nonce = options.nonce ?? `${envelope.id}:${signedAt}`;
  const unsigned = { ...envelope } as SignedRemoteEnvelope;
  const proofBase = {
    schema: "mai.envelope_auth.v1" as const,
    algorithm: "Ed25519" as const,
    signingPublicKey: identity.signing.publicKey,
    signedAt,
    expiresAt,
    nonce,
  };
  const signature = signData(
    null,
    Buffer.from(`${envelopeSigningPayload(unsigned)}\n${stableJson(proofBase)}`, "utf8"),
    identity.signing.privateKey,
  ).toString("base64url");
  return {
    ...unsigned,
    auth: {
      ...proofBase,
      signature,
    },
  };
}

export function verifyRemoteEnvelopeAuth(
  envelope: SignedRemoteEnvelope,
  options: { expectedSigningPublicKey?: string; now?: Date } = {},
): { ok: true; nonce: string } | { ok: false; error: string } {
  if (!envelope.auth) {
    return { ok: false, error: "missing envelope auth" };
  }
  if (envelope.auth.schema !== "mai.envelope_auth.v1" || envelope.auth.algorithm !== "Ed25519") {
    return { ok: false, error: "invalid envelope auth schema" };
  }
  if (options.expectedSigningPublicKey && envelope.auth.signingPublicKey !== options.expectedSigningPublicKey) {
    return { ok: false, error: "unexpected signing public key" };
  }
  if (new Date(envelope.auth.expiresAt).getTime() <= (options.now ?? new Date()).getTime()) {
    return { ok: false, error: "envelope auth expired" };
  }
  const { signature, ...proofBase } = envelope.auth;
  const unsigned: SignedRemoteEnvelope = { ...envelope };
  delete unsigned.auth;
  const valid = verifyData(
    null,
    Buffer.from(`${envelopeSigningPayload(unsigned)}\n${stableJson(proofBase)}`, "utf8"),
    envelope.auth.signingPublicKey,
    Buffer.from(signature, "base64url"),
  );
  return valid ? { ok: true, nonce: envelope.auth.nonce } : { ok: false, error: "invalid envelope signature" };
}
