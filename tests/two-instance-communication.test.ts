import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import type { ConnectionRecord } from "../src/core/types.js";
import { initializeMaiRoot } from "../src/core/paths.js";
import { ThreadService } from "../src/collaboration/threads.js";
import { SessionStore } from "../src/connection/session-store.js";
import { HubIdentityStore } from "../src/identity/keyring.js";
import { createDefaultTools } from "../src/mcp/tools.js";
import { startReceiver, stopAllReceivers } from "../src/server/receiver.js";

describe("two MAI instance communication", () => {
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

  it("real-sends ask and reply between two local MAI receivers", async () => {
    const rootA = await tempRoot("mai-two-a-");
    const rootB = await tempRoot("mai-two-b-");
    const identityA = await new HubIdentityStore(rootA).loadOrCreate();
    const identityB = await new HubIdentityStore(rootB).loadOrCreate();
    const receiverA = await startReceiver({ root: rootA });
    const receiverB = await startReceiver({ root: rootB });
    const endpointA = receiverA.status().endpoint;
    const endpointB = receiverB.status().endpoint;
    assert.ok(endpointA);
    assert.ok(endpointB);

    const base = {
      schema: "mai.connection.v2" as const,
      createdAt: "2026-06-17T00:00:00.000Z",
      updatedAt: "2026-06-17T00:00:00.000Z",
      mode: "remote-mai-bridge" as const,
      status: "active" as const,
      protocol: "remote-mai-bridge",
    };
    const connectionA: ConnectionRecord = {
      ...base,
      id: "connection_two_a",
      localAgentId: "agent_a",
      peerAgentId: "agent_b",
      metadata: {
        remoteConnectionId: "connection_two_b",
        remoteReceiverEndpoint: endpointB,
        remoteSigningPublicKey: identityB.signing.publicKey,
      },
    };
    const connectionB: ConnectionRecord = {
      ...base,
      id: "connection_two_b",
      localAgentId: "agent_b",
      peerAgentId: "agent_a",
      metadata: {
        remoteConnectionId: "connection_two_a",
        remoteReceiverEndpoint: endpointA,
        remoteSigningPublicKey: identityA.signing.publicKey,
      },
    };
    await new SessionStore(rootA).put(connectionA);
    await new SessionStore(rootB).put(connectionB);

    const tools = createDefaultTools();
    const askTool = tools.find((tool) => tool.name === "agent_ask")!;
    const replyTool = tools.find((tool) => tool.name === "agent_reply")!;
    const checkTool = tools.find((tool) => tool.name === "agent_check")!;

    const ask = await askTool.handler({
      root: rootA,
      connectionId: connectionA.id,
      summary: "Can you respond over real transport?",
      body: "A to B ask.",
      deliveryMode: "real",
    }) as { thread: { id: string }; delivery: { status: string } };
    assert.equal(ask.delivery.status, "delivered");
    assert.equal(receiverB.status().received, 1);

    const bThreads = await new ThreadService(rootB).listThreads();
    assert.equal(bThreads.length, 1);
    assert.equal(bThreads[0].metadata?.remoteThreadId, ask.thread.id);

    const reply = await replyTool.handler({
      root: rootB,
      threadId: bThreads[0].id,
      summary: "Real transport response",
      body: "B to A reply.",
      deliveryMode: "real",
    }) as { delivery: { status: string } };
    assert.equal(reply.delivery.status, "delivered");
    assert.equal(receiverA.status().received, 1);

    const aMessages = await new ThreadService(rootA).listMessages(ask.thread.id);
    assert.equal(aMessages.length, 2);
    assert.equal(aMessages.some((message) => message.role === "reply"), true);

    const checkA = await checkTool.handler({ root: rootA }) as { context: { counts: Record<string, number>; receiver: { running: boolean } } };
    const checkB = await checkTool.handler({ root: rootB }) as { context: { counts: Record<string, number>; receiver: { running: boolean } } };
    assert.equal(checkA.context.receiver.running, true);
    assert.equal(checkB.context.receiver.running, true);
    assert.equal(checkA.context.counts.remoteDeliveries, 2);
    assert.equal(checkB.context.counts.remoteDeliveries, 2);
  });
});
