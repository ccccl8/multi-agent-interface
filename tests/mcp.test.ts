import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createDefaultTools } from "../src/mcp/tools.js";
import { TOOL_NAMES } from "../src/mcp/schemas.js";

describe("MCP tool scaffold", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  it("registers all Phase 1 product tool names", () => {
    const names = createDefaultTools().map((tool) => tool.name);
    assert.deepEqual(names, [...TOOL_NAMES]);
  });

  it("agent_init initializes a local root", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "mai-phase1-mcp-"));
    roots.push(root);
    const tool = createDefaultTools().find((entry) => entry.name === "agent_init");
    assert.ok(tool);
    const result = await tool.handler({ root });
    assert.equal((result as { ok: boolean }).ok, true);
    assert.equal((result as { root: string }).root, root);
  });

  it("all product tools have callable handlers", () => {
    for (const tool of createDefaultTools()) {
      assert.equal(typeof tool.handler, "function");
      assert.equal(typeof tool.description, "string");
      assert.equal(tool.inputSchema.type, "object");
    }
  });
});
