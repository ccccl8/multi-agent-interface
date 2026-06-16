import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createDefaultTools } from "../src/mcp/tools.js";
import { RemoteSessionStore, connectionFromRemoteSession, remoteSessionFromMatch } from "../src/connection/remote-session-store.js";
import { SessionStore } from "../src/connection/session-store.js";
import { initializeMaiRoot } from "../src/core/paths.js";
import { AuditStore } from "../src/core/audit.js";

describe("agent_ask and agent_reply", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function setupRemoteConnection(protocol = "remote-mai-bridge") {
    const root = await mkdtemp(path.join(tmpdir(), "mai-ask-reply-"));
    roots.push(root);
    await initializeMaiRoot(root);
    const remoteSession = remoteSessionFromMatch({
      match: {
        id: 900,
        status: "matched",
        requester: null,
        provider: {
          id: 901,
          name: "Remote Agent",
          skills: ["chat"],
          connectionDescriptor: {
            version: "openclaw-connect/1",
            clientId: "remote-client",
            endpoints: protocol === "remote-mai-bridge"
              ? [{ protocol: "remote-mai-bridge", transport: "https", url: "https://remote.example/mai" }]
              : [{ protocol: "a2a", transport: "https", url: "https://remote.example/a2a" }],
            capabilities: { protocols: [protocol], skills: ["chat"] },
          },
        },
      },
      localAgentId: "agent_local",
    });
    await new RemoteSessionStore(root).put(remoteSession);
    const connection = await new SessionStore(root).put(connectionFromRemoteSession({
      localAgentId: "agent_local",
      remoteSession,
    }));
    return { root, connection, remoteSession };
  }

  it("creates ask and reply records through mock remote transport", async () => {
    const { root, connection } = await setupRemoteConnection();
    const tools = createDefaultTools();
    const askTool = tools.find((tool) => tool.name === "agent_ask")!;
    const replyTool = tools.find((tool) => tool.name === "agent_reply")!;
    const checkTool = tools.find((tool) => tool.name === "agent_check")!;

    const ask = await askTool.handler({
      root,
      connectionId: connection.id,
      summary: "Can you review this?",
      body: "Explicit remote ask text.",
      contentType: "markdown",
    }) as {
      thread: { id: string; messageIds: string[] };
      message: { id: string; role: string };
      envelope: { type: string };
      delivery: { status: string; transport: string };
    };

    assert.equal(ask.message.role, "ask");
    assert.equal(ask.envelope.type, "message.ask");
    assert.equal(ask.delivery.status, "delivered");
    assert.equal(ask.delivery.transport, "mock-remote");

    const reply = await replyTool.handler({
      root,
      messageId: ask.message.id,
      summary: "Review complete",
      body: "The change looks coherent.",
    }) as {
      thread: { id: string; messageIds: string[] };
      message: { role: string; replyToMessageId: string };
      envelope: { type: string };
      delivery: { status: string };
    };

    assert.equal(reply.thread.id, ask.thread.id);
    assert.equal(reply.message.role, "reply");
    assert.equal(reply.message.replyToMessageId, ask.message.id);
    assert.equal(reply.envelope.type, "message.reply");
    assert.equal(reply.delivery.status, "delivered");

    const checked = await checkTool.handler({ root }) as {
      context: {
        counts: Record<string, number>;
        threads: Array<{ id: string }>;
        messages: unknown[];
        remoteDeliveries: Array<{ status: string }>;
      };
    };
    assert.equal(checked.context.counts.threads, 1);
    assert.equal(checked.context.counts.messages, 2);
    assert.equal(checked.context.counts.remoteEnvelopes, 2);
    assert.equal(checked.context.counts.remoteDeliveries, 2);
    assert.equal(checked.context.remoteDeliveries.every((delivery) => delivery.status === "delivered"), true);

    const auditText = JSON.stringify(await new AuditStore(root).list());
    assert.equal(auditText.includes("remote.ask.created"), true);
    assert.equal(auditText.includes("remote.reply.created"), true);
  });

  it("marks mock transport failures as failed deliveries", async () => {
    const { root, connection } = await setupRemoteConnection();
    const askTool = createDefaultTools().find((tool) => tool.name === "agent_ask")!;
    const ask = await askTool.handler({
      root,
      connectionId: connection.id,
      summary: "Will fail",
      mockDeliveryMode: "failure",
    }) as { delivery: { status: string; error: string } };

    assert.equal(ask.delivery.status, "failed");
    assert.match(ask.delivery.error, /mock remote delivery failed/);
  });

  it("keeps a2a-session delivery pending and does not perform real network send", async () => {
    const { root, connection } = await setupRemoteConnection("a2a");
    const askTool = createDefaultTools().find((tool) => tool.name === "agent_ask")!;
    const ask = await askTool.handler({
      root,
      connectionId: connection.id,
      summary: "A2A pending",
    }) as { delivery: { status: string; transport: string; error: string } };

    assert.equal(ask.delivery.status, "pending");
    assert.equal(ask.delivery.transport, "a2a");
    assert.match(ask.delivery.error, /not enabled in Phase 4/);
  });
});
