import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import {
  buildA2aHandshakePayload,
  signA2aHandshakePayload,
  validateA2aHandshakePayload,
  verifyA2aHandshakePayload,
} from "../src/handshake/a2a-handshake.js";
import { createA2aSessionTokenRecord } from "../src/handshake/session-token.js";
import { HubIdentityStore } from "../src/identity/keyring.js";
import { AuditStore } from "../src/core/audit.js";

describe("A2A handshake preparation", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "mai-a2a-handshake-"));
    roots.push(root);
    return root;
  }

  it("builds, validates, signs, and verifies handshake payloads without sending network traffic", async () => {
    const root = await tempRoot();
    const identity = await new HubIdentityStore(root).loadOrCreate();
    const payload = buildA2aHandshakePayload({
      sessionId: "remote_session_1",
      connectionId: "connection_1",
      fromAgentId: "agent_a",
      toAgentId: "hub:9",
      endpoint: "https://remote.example/a2a",
      tokenRef: "token_ref_1",
      expiresAt: "2026-06-17T01:00:00Z",
      createdAt: "2026-06-17T00:00:00Z",
      nonce: "nonce",
    });

    validateA2aHandshakePayload(payload);
    const signed = signA2aHandshakePayload(payload, identity);
    assert.equal(signed.schema, "mai.signed_handshake.v1");
    assert.equal(signed.algorithm, "Ed25519");
    assert.equal(verifyA2aHandshakePayload(signed), true);
    assert.equal(JSON.stringify(signed).includes("PRIVATE KEY"), false);
  });

  it("rejects tampered signed handshake payloads", async () => {
    const root = await tempRoot();
    const identity = await new HubIdentityStore(root).loadOrCreate();
    const signed = signA2aHandshakePayload(buildA2aHandshakePayload({
      sessionId: "remote_session_1",
      connectionId: "connection_1",
      fromAgentId: "agent_a",
      toAgentId: "hub:9",
      expiresAt: "2026-06-17T01:00:00Z",
    }), identity);

    signed.payload.toAgentId = "hub:tampered";
    assert.equal(verifyA2aHandshakePayload(signed), false);
  });

  it("creates token records without storing plain bearer tokens", async () => {
    const token = "plain-secret-token";
    const record = createA2aSessionTokenRecord({
      connectionId: "connection_1",
      sessionId: "remote_session_1",
      token,
      expiresAt: "2026-06-17T01:00:00Z",
    });

    assert.equal(record.schema, "mai.a2a_session_token.v1");
    assert.match(record.tokenHash, /^sha256:/);
    assert.equal(JSON.stringify(record).includes(token), false);

    const root = await tempRoot();
    const event = await new AuditStore(root).append({
      type: "a2a.token.test",
      summary: "token redaction",
      details: { token, tokenRef: record.tokenRef, tokenHash: record.tokenHash },
    });
    assert.equal(event.details?.token, "[redacted]");
    assert.equal(event.details?.tokenRef, "[redacted]");
  });
});
