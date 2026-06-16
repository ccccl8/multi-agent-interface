import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { initializeMaiRoot } from "../src/core/paths.js";
import { WorkRecordService } from "../src/collaboration/tasks.js";
import { createDefaultTools } from "../src/mcp/tools.js";
import { AuditStore } from "../src/core/audit.js";

describe("task result and validation records", () => {
  let root: string;

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "mai-phase5-work-"));
    await initializeMaiRoot(root);
  });

  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("runs the work record lifecycle through the service", async () => {
    const service = new WorkRecordService(root);
    const task = await service.createTask({
      title: "Review TypeScript",
      description: "Review the scaffold.",
      priority: "high",
    });
    assert.equal(task.status, "open");

    const updated = await service.updateTask({ taskId: task.id, status: "completed" });
    assert.equal(updated.status, "completed");

    const result = await service.publishResult({
      taskId: task.id,
      summary: "Review completed.",
      artifactPath: "reports/review.md",
    });
    assert.equal(result.taskId, task.id);

    const validation = await service.submitValidation({
      resultId: result.id,
      taskId: task.id,
      status: "passed",
      summary: "Looks good.",
    });
    assert.equal(validation.status, "passed");
    assert.equal((await service.listTasks()).length, 1);
    assert.equal((await service.listResults()).length, 1);
    assert.equal((await service.listValidations()).length, 1);
  });

  it("runs the work record lifecycle through MCP tools", async () => {
    const toolRoot = await mkdtemp(path.join(tmpdir(), "mai-phase5-tools-"));
    const tools = createDefaultTools();
    const createTask = tools.find((tool) => tool.name === "agent_create_task")!;
    const updateTask = tools.find((tool) => tool.name === "agent_update_task")!;
    const publishResult = tools.find((tool) => tool.name === "agent_publish_result")!;
    const submitValidation = tools.find((tool) => tool.name === "agent_submit_validation")!;

    const created = await createTask.handler({
      root: toolRoot,
      title: "Implement tests",
      description: "Add local tests.",
    }) as { task: { id: string; status: string } };
    assert.equal(created.task.status, "open");

    const updated = await updateTask.handler({
      root: toolRoot,
      taskId: created.task.id,
      status: "in_progress",
    }) as { task: { status: string } };
    assert.equal(updated.task.status, "in_progress");

    const result = await publishResult.handler({
      root: toolRoot,
      taskId: created.task.id,
      summary: "Tests added.",
      artifactPath: "tests/work-records.test.ts",
    }) as { result: { id: string; artifactPath: string } };
    assert.equal(result.result.artifactPath, "tests/work-records.test.ts");

    const validation = await submitValidation.handler({
      root: toolRoot,
      resultId: result.result.id,
      taskId: created.task.id,
      status: "passed",
      summary: "Passed locally.",
    }) as { validation: { status: string } };
    assert.equal(validation.validation.status, "passed");

    const audit = await new AuditStore(toolRoot).list();
    assert.ok(audit.some((event) => event.type === "task.created"));
    assert.ok(audit.some((event) => event.type === "result.published"));
    assert.ok(audit.some((event) => event.type === "validation.submitted"));

    await rm(toolRoot, { recursive: true, force: true });
  });
});
