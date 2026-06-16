import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createDefaultTools } from "../src/mcp/tools.js";

describe("work context aggregation", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  it("aggregates local collaboration state through agent_check", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "mai-phase6-check-"));
    roots.push(root);
    const tools = createDefaultTools();
    const register = tools.find((tool) => tool.name === "agent_register_local")!;
    const connect = tools.find((tool) => tool.name === "agent_connect")!;
    const share = tools.find((tool) => tool.name === "agent_share")!;
    const createTask = tools.find((tool) => tool.name === "agent_create_task")!;
    const publishResult = tools.find((tool) => tool.name === "agent_publish_result")!;
    const submitValidation = tools.find((tool) => tool.name === "agent_submit_validation")!;
    const check = tools.find((tool) => tool.name === "agent_check")!;

    const first = await register.handler({ root, displayName: "Agent A", capabilities: ["a"] }) as { agent: { id: string } };
    const second = await register.handler({ root, displayName: "Agent B", capabilities: ["b"] }) as { agent: { id: string } };
    const connected = await connect.handler({
      root,
      localAgentId: first.agent.id,
      peerAgentId: second.agent.id,
    }) as { connection: { id: string } };
    await share.handler({ root, connectionId: connected.connection.id, summary: "Pending context" });
    const task = await createTask.handler({
      root,
      title: "Context task",
      description: "Check aggregation",
      connectionId: connected.connection.id,
    }) as { task: { id: string } };
    const result = await publishResult.handler({
      root,
      taskId: task.task.id,
      summary: "Context result",
    }) as { result: { id: string } };
    await submitValidation.handler({
      root,
      resultId: result.result.id,
      taskId: task.task.id,
      status: "needs_review",
      summary: "Review later",
    });

    const response = await check.handler({ root, auditLimit: 5 }) as {
      ok: boolean;
      context: { counts: Record<string, number> };
    };
    assert.equal(response.ok, true);
    assert.equal(response.context.counts.agents, 2);
    assert.equal(response.context.counts.connections, 1);
    assert.equal(response.context.counts.shares, 1);
    assert.equal(response.context.counts.pendingApprovals, 1);
    assert.equal(response.context.counts.tasks, 1);
    assert.equal(response.context.counts.results, 1);
    assert.equal(response.context.counts.validations, 1);
    assert.ok(response.context.counts.recentAudit > 0);
  });
});
