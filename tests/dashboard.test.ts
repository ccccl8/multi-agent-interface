import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { AuditStore } from "../src/core/audit.js";
import { createDefaultTools } from "../src/mcp/tools.js";

describe("static dashboard export", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "mai-dashboard-"));
    roots.push(root);
    return root;
  }

  function tool(name: string) {
    const found = createDefaultTools().find((entry) => entry.name === name);
    assert.ok(found);
    return found;
  }

  it("exports a chat-like static HTML snapshot with redacted local records", async () => {
    const root = await tempRoot();
    await tool("agent_init").handler({ root });
    const local = await tool("agent_register_local").handler({
      root,
      displayName: "Dashboard Primary",
      capabilities: ["chat"],
    }) as { agent: { id: string } };
    const peer = await tool("agent_register_local").handler({
      root,
      displayName: "Dashboard Helper",
      capabilities: ["chat"],
    }) as { agent: { id: string } };
    const connection = await tool("agent_connect").handler({
      root,
      localAgentId: local.agent.id,
      peerAgentId: peer.agent.id,
    }) as { connection: { id: string } };
    await tool("agent_ask").handler({
      root,
      connectionId: connection.connection.id,
      fromAgentId: local.agent.id,
      toAgentId: peer.agent.id,
      summary: "Can you inspect this smoke test?",
      transportMode: "mock",
    });
    await new AuditStore(root).append({
      type: "hub.connection_request.created",
      actor: local.agent.id,
      target: "hub-request:300",
      summary: "Created public Hub request 300",
      details: { requestId: 300, bearerToken: "secret-token-value" },
    });

    const result = await tool("agent_export_dashboard").handler({
      root,
      title: "Dashboard Smoke",
      maxEvents: 50,
    }) as { dashboardPath: string; summary: { agents: number; connections: number; hubEvents: number; messages: number } };
    const html = await readFile(result.dashboardPath, "utf8");

    assert.equal(result.summary.agents, 2);
    assert.equal(result.summary.connections, 1);
    assert.equal(result.summary.hubEvents, 1);
    assert.equal(result.summary.messages, 1);
    assert.match(html, /Dashboard Smoke/);
    assert.match(html, /Interaction Timeline/);
    assert.match(html, /Created public Hub request 300/);
    assert.match(html, /Can you inspect this smoke test\?/);
    assert.match(html, /\[redacted\]/);
    assert.equal(html.includes("secret-token-value"), false);
    assert.equal(path.relative(root, result.dashboardPath).startsWith(".."), false);
  });

  it("rejects dashboard output paths outside the MAI root", async () => {
    const root = await tempRoot();
    await tool("agent_init").handler({ root });

    await assert.rejects(
      () => tool("agent_export_dashboard").handler({
        root,
        outputPath: path.join(path.dirname(root), "outside.html"),
      }),
      /Path escapes MAI root/,
    );
  });
});
