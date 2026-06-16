import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mapClawCronyAgentToMaiView,
  mapClawCronyDescriptor,
} from "../src/adapters/claw-crony-mapping.js";
import {
  mapLegacyMaiAgentRecord,
  mapLegacyMaiConnectionRecord,
} from "../src/adapters/legacy-mai-mapping.js";

describe("compatibility mapping boundaries", () => {
  it("maps claw-crony agent concepts into MAI views without running claw-crony", () => {
    const view = mapClawCronyAgentToMaiView({
      agentId: 9,
      clientId: "client-9",
      displayName: "Remote Crony",
      skills: ["a2a", "shopping"],
      official: false,
      verified: true,
      connectionDescriptor: {
        version: "openclaw-connect/1",
        publicKeys: {
          encryption: { publicKey: "enc" },
          signing: { publicKey: "sig" },
        },
        endpoints: [{ protocol: "a2a", transport: "http", url: "http://127.0.0.1:4100/a2a" }],
        capabilities: { protocols: ["a2a"], skills: ["shopping"] },
      },
    });

    assert.equal(view.id, "claw-crony:9");
    assert.equal(view.displayName, "Remote Crony");
    assert.equal(view.kind, "business");
    assert.deepEqual(view.protocols, ["a2a"]);
    assert.equal(view.hasEncryptionKey, true);
    assert.equal(view.hasSigningKey, true);
  });

  it("normalizes claw-crony descriptors through the MAI descriptor model", () => {
    const descriptor = mapClawCronyDescriptor({
      version: "openclaw-connect/1",
      endpoints: [{ protocol: "remote-mai-bridge", transport: "ws", url: "wss://remote.example/mai" }],
      capabilities: { protocols: ["remote-mai-bridge"] },
    });

    assert.equal(descriptor.version, "openclaw-connect/1");
    assert.deepEqual(descriptor.capabilities.protocols, ["remote-mai-bridge"]);
    assert.equal(descriptor.endpoints.length, 1);
  });

  it("maps legacy MAI agent records without reading legacy storage", () => {
    const record = mapLegacyMaiAgentRecord({
      id: "old-agent",
      name: "Old Agent",
      skills: ["review"],
      modes: ["local-records", "not-supported"],
      kind: "local",
      trustLevel: "local",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
    });

    assert.equal(record.schema, "mai.agent.v2");
    assert.equal(record.id, "old-agent");
    assert.equal(record.displayName, "Old Agent");
    assert.deepEqual(record.capabilities, ["review"]);
    assert.deepEqual(record.modes, ["local-records", "local-records"]);
  });

  it("maps legacy MAI connection records to Phase 2 records", () => {
    const record = mapLegacyMaiConnectionRecord({
      id: "old-connection",
      localAgentId: "a",
      peerAgentId: "b",
      mode: "remote-mai-bridge",
      protocol: "legacy-json",
      status: "active",
    });

    assert.equal(record.schema, "mai.connection.v2");
    assert.equal(record.id, "old-connection");
    assert.equal(record.mode, "remote-mai-bridge");
    assert.equal(record.protocol, "legacy-json");
    assert.equal(record.status, "active");
  });
});
