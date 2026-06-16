import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { initializeMaiRoot } from "../src/core/paths.js";
import { AgentRegistry } from "../src/identity/registry.js";
import { ConnectionManager } from "../src/connection/connection-manager.js";
import { ShareService } from "../src/collaboration/shares.js";
import { createDefaultTools } from "../src/mcp/tools.js";

describe("share approval flow", () => {
  let root: string;

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "mai-phase4-share-"));
    await initializeMaiRoot(root);
  });

  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("creates pending approval and delivers only after approval", async () => {
    const registry = new AgentRegistry(root);
    const local = await registry.register({ displayName: "Local", capabilities: ["planning"] });
    const peer = await registry.register({ displayName: "Peer", capabilities: ["review"] });
    const connection = await new ConnectionManager(root).connect(local, peer);
    const service = new ShareService(root);

    const { share, approval } = await service.createShare({
      connection,
      summary: "Please review this diff.",
      body: "diff --git a/file b/file",
      contentType: "diff",
    });
    assert.equal(share.status, "pending_approval");
    assert.equal(approval.status, "pending");
    assert.equal((await service.listDeliveries()).length, 0);

    const approved = await service.approve({ approvalId: approval.id });
    assert.equal(approved.share.status, "delivered");
    assert.equal(approved.delivery.shareId, share.id);
    assert.equal((await service.listDeliveries()).length, 1);
  });

  it("rejects a share without creating delivery", async () => {
    const registry = new AgentRegistry(root);
    const local = await registry.register({ displayName: "Reject Local", capabilities: ["planning"] });
    const peer = await registry.register({ displayName: "Reject Peer", capabilities: ["review"] });
    const connection = await new ConnectionManager(root).connect(local, peer);
    const service = new ShareService(root);
    const beforeDeliveries = (await service.listDeliveries()).length;

    const { share, approval } = await service.createShare({ connection, summary: "Do not share this." });
    const rejected = await service.reject({ approvalId: approval.id, reason: "not needed" });
    assert.equal(rejected.share.status, "rejected");
    assert.equal(rejected.approval.status, "rejected");
    assert.equal(rejected.approval.shareId, share.id);
    assert.equal((await service.listDeliveries()).length, beforeDeliveries);
  });

  it("runs share approval through MCP tools", async () => {
    const toolRoot = await mkdtemp(path.join(tmpdir(), "mai-phase4-tools-"));
    const tools = createDefaultTools();
    const register = tools.find((tool) => tool.name === "agent_register_local")!;
    const connect = tools.find((tool) => tool.name === "agent_connect")!;
    const shareTool = tools.find((tool) => tool.name === "agent_share")!;
    const review = tools.find((tool) => tool.name === "agent_review_pending_share")!;
    const approve = tools.find((tool) => tool.name === "agent_approve_share")!;

    const first = await register.handler({ root: toolRoot, displayName: "Agent A", capabilities: ["a"] }) as { agent: { id: string } };
    const second = await register.handler({ root: toolRoot, displayName: "Agent B", capabilities: ["b"] }) as { agent: { id: string } };
    const connected = await connect.handler({
      root: toolRoot,
      localAgentId: first.agent.id,
      peerAgentId: second.agent.id,
    }) as { connection: { id: string } };
    const shared = await shareTool.handler({
      root: toolRoot,
      connectionId: connected.connection.id,
      summary: "Share through MCP",
    }) as { approval: { id: string } };
    const pending = await review.handler({ root: toolRoot }) as { count: number };
    assert.equal(pending.count, 1);

    const approved = await approve.handler({ root: toolRoot, approvalId: shared.approval.id }) as { ok: boolean; delivery: { status: string } };
    assert.equal(approved.ok, true);
    assert.equal(approved.delivery.status, "delivered");

    await rm(toolRoot, { recursive: true, force: true });
  });
});
