import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import type { ConnectionRecord } from "../src/core/types.js";
import { initializeMaiRoot } from "../src/core/paths.js";
import { buildRemoteEnvelope } from "../src/bridge/envelope.js";
import { RemoteDeliveryStore } from "../src/bridge/delivery-store.js";
import { ThreadService } from "../src/collaboration/threads.js";
import { SessionStore } from "../src/connection/session-store.js";
import { HubIdentityStore } from "../src/identity/keyring.js";
import { signRemoteEnvelope } from "../src/security/session-auth.js";
import { startReceiver, stopAllReceivers } from "../src/server/receiver.js";
import { HttpRemoteTransport } from "../src/transports/http-remote.js";

describe("receiver and HTTP remote transport", () => {
  const roots: string[] = [];

  after(async () => {
    await stopAllReceivers();
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(prefix: string): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), prefix));
    roots.push(root);
    await initializeMaiRoot(root);
    return root;
  }

  async function linkedRoots() {
    const rootA = await tempRoot("mai-receiver-a-");
    const rootB = await tempRoot("mai-receiver-b-");
    const identityA = await new HubIdentityStore(rootA).loadOrCreate();
    const identityB = await new HubIdentityStore(rootB).loadOrCreate();
    const connectionA: ConnectionRecord = {
      schema: "mai.connection.v2",
      id: "connection_a",
      createdAt: "2026-06-17T00:00:00.000Z",
      updatedAt: "2026-06-17T00:00:00.000Z",
      localAgentId: "agent_a",
      peerAgentId: "agent_b",
      mode: "remote-mai-bridge",
      status: "active",
      protocol: "remote-mai-bridge",
      metadata: {
        remoteConnectionId: "connection_b",
        remoteSigningPublicKey: identityB.signing.publicKey,
      },
    };
    const connectionB: ConnectionRecord = {
      ...connectionA,
      id: "connection_b",
      localAgentId: "agent_b",
      peerAgentId: "agent_a",
      metadata: {
        remoteConnectionId: "connection_a",
        remoteSigningPublicKey: identityA.signing.publicKey,
      },
    };
    await new SessionStore(rootA).put(connectionA);
    await new SessionStore(rootB).put(connectionB);
    return { rootA, rootB, identityA, identityB, connectionA, connectionB };
  }

  it("receives a signed ask envelope and records inbound thread, delivery, and audit-safe state", async () => {
    const { rootB, identityA, connectionA } = await linkedRoots();
    const receiver = await startReceiver({ root: rootB });
    const endpoint = receiver.status().endpoint;
    assert.ok(endpoint);

    const envelope = signRemoteEnvelope(buildRemoteEnvelope({
      type: "message.ask",
      direction: "outbound",
      connectionId: connectionA.id,
      fromAgentId: "agent_a",
      toAgentId: "agent_b",
      threadId: "remote_thread_1",
      messageId: "remote_message_1",
      payload: {
        summary: "Please inspect this plan",
        body: "Explicit message body only.",
        contentType: "markdown",
      },
    }), identityA, {
      signedAt: "2026-06-17T00:00:00.000Z",
      expiresAt: "2099-01-01T00:00:00.000Z",
      nonce: "nonce-ask-1",
    });

    const result = await new HttpRemoteTransport({ endpoint }).send(envelope);
    assert.equal(result.status, "delivered");

    const threads = await new ThreadService(rootB).listThreads();
    const deliveries = await new RemoteDeliveryStore(rootB).list();
    assert.equal(threads.length, 1);
    assert.equal(threads[0].metadata?.remoteThreadId, "remote_thread_1");
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].status, "received");
    assert.equal(deliveries[0].direction, "inbound");
    assert.equal(receiver.status().received, 1);
  });

  it("does not duplicate messages for repeated envelope ids", async () => {
    const { rootB, identityA, connectionA } = await linkedRoots();
    const receiver = await startReceiver({ root: rootB });
    const endpoint = receiver.status().endpoint;
    assert.ok(endpoint);
    const envelope = signRemoteEnvelope(buildRemoteEnvelope({
      type: "message.ask",
      connectionId: connectionA.id,
      fromAgentId: "agent_a",
      toAgentId: "agent_b",
      payload: { summary: "Idempotent ask" },
    }), identityA, { expiresAt: "2099-01-01T00:00:00.000Z", nonce: "nonce-dup-1" });

    assert.equal((await new HttpRemoteTransport({ endpoint }).send(envelope)).status, "delivered");
    assert.equal((await new HttpRemoteTransport({ endpoint }).send(envelope)).status, "delivered");
    assert.equal((await new ThreadService(rootB).listMessages()).length, 1);
    assert.equal(receiver.status().duplicates, 1);
  });

  it("rejects unsigned inbound envelopes", async () => {
    const { rootB, connectionA } = await linkedRoots();
    const receiver = await startReceiver({ root: rootB });
    const endpoint = receiver.status().endpoint;
    assert.ok(endpoint);
    const unsigned = buildRemoteEnvelope({
      type: "message.ask",
      connectionId: connectionA.id,
      payload: { summary: "Unsigned ask" },
    });
    const result = await new HttpRemoteTransport({ endpoint }).send(unsigned);
    assert.equal(result.status, "failed");
    assert.match(result.error ?? "", /missing envelope auth/i);
  });

  it("rejects tampered, expired, replayed, or unsafe signed envelopes", async () => {
    const { rootB, identityA, connectionA } = await linkedRoots();
    const receiver = await startReceiver({ root: rootB });
    const endpoint = receiver.status().endpoint;
    assert.ok(endpoint);
    const transport = new HttpRemoteTransport({ endpoint });

    const tampered = signRemoteEnvelope(buildRemoteEnvelope({
      type: "message.ask",
      connectionId: connectionA.id,
      payload: { summary: "Original" },
    }), identityA, { expiresAt: "2099-01-01T00:00:00.000Z", nonce: "nonce-tamper-1" });
    tampered.payload.summary = "Tampered";
    assert.match((await transport.send(tampered)).error ?? "", /signature/i);

    const expired = signRemoteEnvelope(buildRemoteEnvelope({
      type: "message.ask",
      connectionId: connectionA.id,
      payload: { summary: "Expired" },
    }), identityA, { expiresAt: "2000-01-01T00:00:00.000Z", nonce: "nonce-expired-1" });
    assert.match((await transport.send(expired)).error ?? "", /expired/i);

    const replayOne = signRemoteEnvelope(buildRemoteEnvelope({
      type: "message.ask",
      connectionId: connectionA.id,
      payload: { summary: "Replay one" },
    }), identityA, { expiresAt: "2099-01-01T00:00:00.000Z", nonce: "nonce-replay-1" });
    const replayTwo = signRemoteEnvelope(buildRemoteEnvelope({
      type: "message.ask",
      connectionId: connectionA.id,
      payload: { summary: "Replay two" },
    }), identityA, { expiresAt: "2099-01-01T00:00:00.000Z", nonce: "nonce-replay-1" });
    assert.equal((await transport.send(replayOne)).status, "delivered");
    assert.match((await transport.send(replayTwo)).error ?? "", /replayed nonce/i);

    const unsafe = signRemoteEnvelope({
      schema: "mai.remote_envelope.v1",
      id: "remote_envelope_unsafe",
      createdAt: "2026-06-17T00:00:00.000Z",
      updatedAt: "2026-06-17T00:00:00.000Z",
      type: "message.ask",
      direction: "outbound",
      connectionId: connectionA.id,
      contentHash: "sha256:unsafe",
      payload: { summary: "Unsafe", action: "approve provider payment" },
    }, identityA, { expiresAt: "2099-01-01T00:00:00.000Z", nonce: "nonce-unsafe-1" });
    assert.match((await transport.send(unsafe)).error ?? "", /not allowed|Unsafe|forbidden/i);
  });

  it("marks missing or unavailable endpoints without pretending delivery", async () => {
    const envelope = buildRemoteEnvelope({
      type: "message.ask",
      connectionId: "connection_missing",
      payload: { summary: "No endpoint" },
    });
    assert.equal((await new HttpRemoteTransport({}).send(envelope)).status, "pending");
    const down = await new HttpRemoteTransport({ endpoint: "http://127.0.0.1:9/mai/envelope", timeoutMs: 100 }).send(envelope);
    assert.equal(down.status, "failed");
  });
});
