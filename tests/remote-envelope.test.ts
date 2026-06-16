import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { RemoteDeliveryStore } from "../src/bridge/delivery-store.js";
import { buildRemoteEnvelope } from "../src/bridge/envelope.js";
import { initializeMaiRoot } from "../src/core/paths.js";

describe("remote envelope and delivery records", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "mai-envelope-"));
    roots.push(root);
    await initializeMaiRoot(root);
    return root;
  }

  it("builds safe message envelopes with stable content hashes", () => {
    const envelope = buildRemoteEnvelope({
      type: "message.ask",
      connectionId: "connection_1",
      sessionId: "remote_session_1",
      threadId: "thread_1",
      messageId: "message_1",
      fromAgentId: "agent_a",
      toAgentId: "hub:9",
      payload: {
        summary: "Question",
        body: "Explicit text only",
      },
    });

    assert.equal(envelope.schema, "mai.remote_envelope.v1");
    assert.equal(envelope.direction, "outbound");
    assert.equal(envelope.type, "message.ask");
    assert.match(envelope.contentHash, /^sha256:/);
    assert.equal(envelope.payload.body, "Explicit text only");
  });

  it("rejects payloads that ask for unauthorized file, audit, memory, credential, or payment data", () => {
    assert.throws(() => buildRemoteEnvelope({
      type: "message.ask",
      connectionId: "connection_1",
      payload: { action: "read local file C:/secret.txt" },
    }), /Unsafe remote envelope payload/);

    assert.throws(() => buildRemoteEnvelope({
      type: "message.ask",
      connectionId: "connection_1",
      payload: { credential: "secret" },
    }), /Unsafe remote envelope payload/);

    assert.throws(() => buildRemoteEnvelope({
      type: "message.ask",
      connectionId: "connection_1",
      payload: { paymentCard: "4111111111111111" },
    }), /Unsafe remote envelope payload/);
  });

  it("records remote delivery lifecycle", async () => {
    const root = await tempRoot();
    const store = new RemoteDeliveryStore(root);
    const delivery = await store.create({
      envelopeId: "env_1",
      connectionId: "connection_1",
      sessionId: "remote_session_1",
      transport: "mock-remote",
    });

    assert.equal(delivery.schema, "mai.remote_delivery.v1");
    assert.equal(delivery.status, "pending");
    const delivered = await store.updateStatus(delivery.id, "delivered");
    assert.equal(delivered.status, "delivered");
    assert.ok(delivered.deliveredAt);
    const failed = await store.updateStatus(delivery.id, "failed", "timeout");
    assert.equal(failed.status, "failed");
    assert.equal(failed.error, "timeout");
    assert.equal((await store.list()).length, 1);
  });
});
