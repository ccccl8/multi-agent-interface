import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createDefaultTools } from "../src/mcp/tools.js";
import { stopAllReceivers } from "../src/server/receiver.js";

describe("receiver MCP tools", () => {
  const roots: string[] = [];

  after(async () => {
    await stopAllReceivers();
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "mai-receiver-tools-"));
    roots.push(root);
    return root;
  }

  it("starts, reports, and stops a localhost receiver through MCP handlers", async () => {
    const root = await tempRoot();
    const tools = createDefaultTools();
    const start = tools.find((tool) => tool.name === "agent_start_receiver")!;
    const status = tools.find((tool) => tool.name === "agent_receiver_status")!;
    const stop = tools.find((tool) => tool.name === "agent_stop_receiver")!;

    const started = await start.handler({ root }) as { receiver: { running: boolean; endpoint?: string } };
    assert.equal(started.receiver.running, true);
    assert.match(started.receiver.endpoint ?? "", /^http:\/\/127\.0\.0\.1:\d+\/mai\/envelope$/);

    const checked = await status.handler({ root }) as { receiver: { running: boolean; endpoint?: string } };
    assert.equal(checked.receiver.running, true);
    assert.equal(checked.receiver.endpoint, started.receiver.endpoint);

    const stopped = await stop.handler({ root }) as { receiver: { running: boolean } };
    assert.equal(stopped.receiver.running, false);
  });
});
