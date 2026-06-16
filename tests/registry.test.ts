import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { AgentRegistry } from "../src/identity/registry.js";
import { initializeMaiRoot } from "../src/core/paths.js";
import { createDefaultTools } from "../src/mcp/tools.js";

describe("local agent registry", () => {
  let root: string;

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "mai-phase2-registry-"));
    await initializeMaiRoot(root);
  });

  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("registers and finds local agents through the registry service", async () => {
    const registry = new AgentRegistry(root);
    const reviewer = await registry.register({
      displayName: "TypeScript Reviewer",
      description: "Reviews TypeScript diffs",
      capabilities: ["code_review", "typescript"],
    });
    const writer = await registry.register({
      displayName: "Doc Writer",
      capabilities: ["documentation"],
    });

    const all = await registry.find();
    assert.equal(all.length, 2);
    assert.ok(all.some((agent) => agent.id === reviewer.id));
    assert.ok(all.some((agent) => agent.id === writer.id));

    const matches = await registry.find("typescript");
    assert.deepEqual(matches.map((agent) => agent.displayName), ["TypeScript Reviewer"]);
  });

  it("registers and finds local agents through MCP tools", async () => {
    const toolRoot = await mkdtemp(path.join(tmpdir(), "mai-phase2-tools-"));
    const tools = createDefaultTools();
    const register = tools.find((tool) => tool.name === "agent_register_local");
    const find = tools.find((tool) => tool.name === "agent_find");
    assert.ok(register);
    assert.ok(find);

    const registered = await register.handler({
      root: toolRoot,
      displayName: "Search Agent",
      capabilities: ["search", "research"],
    });
    assert.equal((registered as { ok: boolean }).ok, true);

    const result = await find.handler({ root: toolRoot, query: "research" });
    assert.equal((result as { ok: boolean }).ok, true);
    assert.equal((result as { count: number }).count, 1);

    await rm(toolRoot, { recursive: true, force: true });
  });
});
