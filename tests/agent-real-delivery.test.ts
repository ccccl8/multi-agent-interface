import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import type { ConnectionRecord } from "../src/core/types.js";
import { initializeMaiRoot } from "../src/core/paths.js";
import { RemoteDeliveryStore } from "../src/bridge/delivery-store.js";
import { ThreadService } from "../src/collaboration/threads.js";
import { SessionStore } from "../src/connection/session-store.js";
import { HubIdentityStore } from "../src/identity/keyring.js";
import { createDefaultTools } from "../src/mcp/tools.js";
import { startReceiver, stopAllReceivers } from "../src/server/receiver.js";

describe("agent real remote delivery", () => {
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

  it("agent_ask real-sends a signed envelope to another MAI receiver", async () => {
    const rootA = await tempRoot("mai-real-a-");
    const rootB = await tempRoot("mai-real-b-");
    const identityA = await new HubIdentityStore(rootA).loadOrCreate();
    const identityB = await new HubIdentityStore(rootB).loadOrCreate();
    const receiverB = await startReceiver({ root: rootB });
    const endpointB = receiverB.status().endpoint;
    assert.ok(endpointB);

    const connectionA: ConnectionRecord = {
      schema: "mai.connection.v2",
      id: "connection_a_real",
      createdAt: "2026-06-17T00:00:00.000Z",
      updatedAt: "2026-06-17T00:00:00.000Z",
      localAgentId: "agent_a",
      peerAgentId: "agent_b",
      mode: "remote-mai-bridge",
      status: "active",
      protocol: "remote-mai-bridge",
      metadata: {
        remoteConnectionId: "connection_b_real",
        remoteReceiverEndpoint: endpointB,
        remoteSigningPublicKey: identityB.signing.publicKey,
      },
    };
    const connectionB: ConnectionRecord = {
      ...connectionA,
      id: "connection_b_real",
      localAgentId: "agent_b",
      peerAgentId: "agent_a",
      metadata: {
        remoteConnectionId: "connection_a_real",
        remoteSigningPublicKey: identityA.signing.publicKey,
      },
    };
    await new SessionStore(rootA).put(connectionA);
    await new SessionStore(rootB).put(connectionB);

    const askTool = createDefaultTools().find((tool) => tool.name === "agent_ask")!;
    const result = await askTool.handler({
      root: rootA,
      connectionId: connectionA.id,
      summary: "Real delivery ask",
      body: "This should cross the local HTTP receiver boundary.",
      deliveryMode: "real",
    }) as { delivery: { status: string; transport: string }; envelope: { auth?: unknown } };

    assert.equal(result.delivery.status, "delivered");
    assert.equal(result.delivery.transport, "http-remote");
    assert.ok(result.envelope.auth);
    assert.equal((await new ThreadService(rootB).listMessages()).length, 1);
    const inboundDeliveries = await new RemoteDeliveryStore(rootB).list();
    assert.equal(inboundDeliveries.length, 1);
    assert.equal(inboundDeliveries[0].status, "received");
    assert.equal(receiverB.status().received, 1);
  });

  it("agent_send_pending retries a pending real delivery after endpoint configuration", async () => {
    const rootA = await tempRoot("mai-pending-a-");
    const rootB = await tempRoot("mai-pending-b-");
    const identityA = await new HubIdentityStore(rootA).loadOrCreate();
    const identityB = await new HubIdentityStore(rootB).loadOrCreate();
    const connectionA: ConnectionRecord = {
      schema: "mai.connection.v2",
      id: "connection_pending_a",
      createdAt: "2026-06-17T00:00:00.000Z",
      updatedAt: "2026-06-17T00:00:00.000Z",
      localAgentId: "agent_a",
      peerAgentId: "agent_b",
      mode: "remote-mai-bridge",
      status: "active",
      protocol: "remote-mai-bridge",
      metadata: {
        remoteConnectionId: "connection_pending_b",
        remoteSigningPublicKey: identityB.signing.publicKey,
      },
    };
    await new SessionStore(rootA).put(connectionA);
    const tools = createDefaultTools();
    const askTool = tools.find((tool) => tool.name === "agent_ask")!;
    const retryTool = tools.find((tool) => tool.name === "agent_send_pending")!;
    const pending = await askTool.handler({
      root: rootA,
      connectionId: connectionA.id,
      summary: "Pending until endpoint is configured",
      deliveryMode: "real",
    }) as { delivery: { id: string; status: string } };
    assert.equal(pending.delivery.status, "pending");

    const receiverB = await startReceiver({ root: rootB });
    const endpointB = receiverB.status().endpoint;
    assert.ok(endpointB);
    await new SessionStore(rootB).put({
      ...connectionA,
      id: "connection_pending_b",
      localAgentId: "agent_b",
      peerAgentId: "agent_a",
      metadata: {
        remoteConnectionId: "connection_pending_a",
        remoteSigningPublicKey: identityA.signing.publicKey,
      },
    });
    await new SessionStore(rootA).put({
      ...connectionA,
      metadata: {
        ...connectionA.metadata,
        remoteReceiverEndpoint: endpointB,
      },
    });

    const retried = await retryTool.handler({
      root: rootA,
      deliveryId: pending.delivery.id,
    }) as { count: number; results: Array<{ delivery: { status: string } }> };
    assert.equal(retried.count, 1);
    assert.equal(retried.results[0].delivery.status, "delivered");
    assert.equal(receiverB.status().received, 1);
  });
});
