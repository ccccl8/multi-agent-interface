import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeConnectionDescriptor, summarizeDescriptor } from "../src/connection/remote-descriptor.js";

describe("openclaw-connect descriptor normalization", () => {
  it("normalizes public keys, protocols, endpoints, capabilities, and metadata", () => {
    const normalized = normalizeConnectionDescriptor({
      version: "openclaw-connect/1",
      clientId: "client-1",
      displayName: "Remote Agent",
      publicKeys: {
        encryption: { type: "X25519", publicKey: "enc-key", keyVersion: 2 },
        signing: { type: "Ed25519", publicKey: "sign-key", algorithm: "ED25519", status: "ACTIVE" },
      },
      endpoints: [
        {
          protocol: "A2A",
          transport: "JSONRPC",
          url: "https://agent.example/a2a",
          auth: "Bearer",
          metadata: { agentCardUrl: "https://agent.example/.well-known/agent.json" },
        },
        {
          protocol: "openapi",
          transport: "https",
          url: "https://agent.example/openapi.json",
        },
      ],
      capabilities: {
        skills: ["Code_Review", "typescript", "typescript"],
        protocols: ["a2a", "custom-http"],
        inputModes: ["Text", "application/json"],
        outputModes: ["Text"],
        metadata: { streaming: false },
      },
      metadata: { implementation: "claw-crony" },
    });

    assert.equal(normalized.version, "openclaw-connect/1");
    assert.equal(normalized.clientId, "client-1");
    assert.equal(normalized.publicKeys.encryption?.publicKey, "enc-key");
    assert.equal(normalized.publicKeys.signing?.algorithm, "ed25519");
    assert.deepEqual(normalized.endpoints.map((endpoint) => `${endpoint.protocol}/${endpoint.transport}`), [
      "a2a/jsonrpc",
      "openapi/https",
    ]);
    assert.deepEqual(normalized.capabilities.skills, ["code_review", "typescript"]);
    assert.deepEqual(normalized.capabilities.protocols, ["a2a", "custom-http", "openapi"]);
    assert.deepEqual(normalized.capabilities.inputModes, ["text", "application/json"]);
    assert.equal(normalized.metadata?.implementation, "claw-crony");
    assert.deepEqual(normalized.warnings, []);
  });

  it("returns warnings for missing or malformed descriptors", () => {
    const missing = normalizeConnectionDescriptor(null);
    assert.equal(missing.version, "unknown");
    assert.deepEqual(missing.warnings, ["descriptor is missing"]);

    const malformed = normalizeConnectionDescriptor({
      version: "other",
      endpoints: [
        { protocol: "a2a", transport: "jsonrpc" },
      ],
    });
    assert.equal(malformed.version, "unknown");
    assert.equal(malformed.endpoints.length, 0);
    assert.ok(malformed.warnings.some((warning) => warning.includes("unsupported descriptor version")));
    assert.ok(malformed.warnings.some((warning) => warning.includes("ignored endpoint")));
  });

  it("summarizes descriptor availability for views", () => {
    const summary = summarizeDescriptor({
      version: "openclaw-connect/1",
      publicKeys: {
        encryption: { publicKey: "enc-key" },
      },
      endpoints: [
        { protocol: "custom-http", transport: "https", url: "https://provider.example" },
      ],
    });

    assert.deepEqual(summary.protocols, ["custom-http"]);
    assert.equal(summary.endpointCount, 1);
    assert.equal(summary.hasEncryptionKey, true);
    assert.equal(summary.hasSigningKey, false);
  });
});
