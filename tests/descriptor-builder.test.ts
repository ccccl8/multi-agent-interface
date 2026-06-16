import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildConnectionDescriptor } from "../src/connection/descriptor-builder.js";
import type { AgentRecord } from "../src/core/types.js";
import type { PublicHubIdentity } from "../src/identity/keyring.js";

const agent: AgentRecord = {
  schema: "mai.agent.v2",
  id: "agent_1",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  displayName: "Local Agent",
  description: "Can help with code review",
  capabilities: ["code_review", "typescript"],
  modes: ["local-records"],
  kind: "local",
  trustLevel: "local",
};

const identity: PublicHubIdentity = {
  schema: "mai.hub_identity.public.v1",
  clientId: "mai_test",
  signingPublicKey: "signing-public",
  signingAlgorithm: "Ed25519",
  encryptionPublicKey: "encryption-public",
  encryptionAlgorithm: "X25519",
};

describe("connection descriptor builder", () => {
  it("builds an openclaw-connect/1 descriptor from local agent and public keys", () => {
    const descriptor = buildConnectionDescriptor({
      agent,
      identity,
      protocols: ["remote-mai-bridge", "a2a", "mcp", "custom-http"],
      endpoints: [
        { protocol: "remote-mai-bridge", transport: "https", url: "https://agent.example/mai" },
        { protocol: "a2a", transport: "https", url: "https://agent.example/a2a" },
      ],
      inputModes: ["text", "json"],
      outputModes: ["text", "markdown"],
      metadata: { workspace: "declared-only" },
    });

    assert.equal(descriptor.version, "openclaw-connect/1");
    assert.equal(descriptor.clientId, "mai_test");
    assert.equal(descriptor.displayName, "Local Agent");
    assert.equal(descriptor.publicKeys?.signing?.publicKey, "signing-public");
    assert.equal(descriptor.publicKeys?.encryption?.publicKey, "encryption-public");
    assert.deepEqual(descriptor.capabilities?.skills, ["code_review", "typescript"]);
    assert.deepEqual(descriptor.capabilities?.protocols, ["remote-mai-bridge", "a2a", "mcp", "custom-http"]);
    assert.equal(descriptor.endpoints?.length, 2);
  });

  it("does not invent endpoints or include unsupported endpoint protocols", () => {
    const descriptor = buildConnectionDescriptor({
      agent,
      identity,
      protocols: ["remote-mai-bridge"],
      endpoints: [
        { protocol: "unsupported", transport: "https", url: "https://bad.example" },
        { protocol: "mcp", transport: "stdio", url: "stdio:declared-provider" },
      ],
    });

    assert.deepEqual(descriptor.capabilities?.protocols, ["remote-mai-bridge", "mcp"]);
    assert.deepEqual(descriptor.endpoints, [
      { protocol: "mcp", transport: "stdio", url: "stdio:declared-provider", auth: undefined, metadata: undefined },
    ]);
    assert.equal(JSON.stringify(descriptor).includes("127.0.0.1"), false);
    assert.equal(JSON.stringify(descriptor).includes("localhost"), false);
  });
});
