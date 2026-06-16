import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { initializeMaiRoot } from "../src/core/paths.js";
import { AgentRegistry } from "../src/identity/registry.js";
import { ConnectionManager } from "../src/connection/connection-manager.js";
import { createDefaultTools } from "../src/mcp/tools.js";
import { AuditStore } from "../src/core/audit.js";
import { MemoryStore } from "../src/core/memory.js";

describe("local connections", () => {
  let root: string;

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "mai-phase3-connection-"));
    await initializeMaiRoot(root);
  });

  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("creates a local-records connection through the service", async () => {
    const registry = new AgentRegistry(root);
    const local = await registry.register({ displayName: "Local", capabilities: ["planning"] });
    const peer = await registry.register({ displayName: "Peer", capabilities: ["review"] });
    const manager = new ConnectionManager(root);

    const connection = await manager.connect(local, peer);
    assert.equal(connection.mode, "local-records");
    assert.equal(connection.status, "active");

    const listed = await manager.list();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, connection.id);
  });

  it("creates and lists connections through MCP tools with audit and memory", async () => {
    const toolRoot = await mkdtemp(path.join(tmpdir(), "mai-phase3-tools-"));
    const tools = createDefaultTools();
    const register = tools.find((tool) => tool.name === "agent_register_local")!;
    const connect = tools.find((tool) => tool.name === "agent_connect")!;
    const list = tools.find((tool) => tool.name === "agent_list_connections")!;

    const first = await register.handler({ root: toolRoot, displayName: "Agent A", capabilities: ["a"] }) as { agent: { id: string } };
    const second = await register.handler({ root: toolRoot, displayName: "Agent B", capabilities: ["b"] }) as { agent: { id: string } };
    const connected = await connect.handler({
      root: toolRoot,
      localAgentId: first.agent.id,
      peerAgentId: second.agent.id,
    }) as { ok: boolean; connection: { id: string; mode: string } };

    assert.equal(connected.ok, true);
    assert.equal(connected.connection.mode, "local-records");

    const listed = await list.handler({ root: toolRoot }) as { count: number };
    assert.equal(listed.count, 1);

    const audit = await new AuditStore(toolRoot).list();
    assert.ok(audit.some((event) => event.type === "connection.created"));

    const memory = await new MemoryStore(toolRoot).listConnectionEvents();
    assert.equal(memory.length, 1);
    assert.equal(memory[0].connectionId, connected.connection.id);

    await rm(toolRoot, { recursive: true, force: true });
  });
});
