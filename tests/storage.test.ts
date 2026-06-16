import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { AuditStore } from "../src/core/audit.js";
import { initializeMaiRoot, rootPath, assertInsideRoot } from "../src/core/paths.js";
import { JsonCollectionStore } from "../src/core/storage.js";

interface TestRecord {
  id: string;
  value: string;
}

describe("core storage and audit", () => {
  let root: string;

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "mai-phase1-storage-"));
  });

  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("initializes the MAI root directories", async () => {
    const result = await initializeMaiRoot(root);
    assert.equal(result.root, root);
    assert.ok(result.createdDirectories.some((entry) => entry.endsWith("agents")));
    assert.ok(result.createdDirectories.some((entry) => entry.endsWith("memory")));
  });

  it("rejects paths outside the root", () => {
    assert.throws(() => assertInsideRoot(root, path.resolve(root, "..", "outside.json")), /escapes MAI root/);
    assert.doesNotThrow(() => rootPath(root, "agents", "agent.json"));
  });

  it("writes and lists collection records", async () => {
    await initializeMaiRoot(root);
    const store = new JsonCollectionStore<TestRecord>(root, "agents");
    await store.put({ id: "agent_a", value: "A" });
    await store.put({ id: "agent_b", value: "B" });
    const records = await store.list();
    assert.deepEqual(records.map((record) => record.id), ["agent_a", "agent_b"]);
  });

  it("appends audit events and redacts secret fields", async () => {
    await initializeMaiRoot(root);
    const audit = new AuditStore(root);
    await audit.append({
      type: "test.event",
      summary: "test summary",
      details: { token: "secret", nested: { authorization: "bearer x", safe: "ok" } },
    });
    const events = await audit.list();
    assert.equal(events.length, 1);
    assert.equal(events[0].details?.token, "[redacted]");
    assert.deepEqual(events[0].details?.nested, { authorization: "[redacted]", safe: "ok" });
  });
});
