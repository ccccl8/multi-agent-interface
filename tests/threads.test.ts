import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { initializeMaiRoot } from "../src/core/paths.js";
import { ThreadService } from "../src/collaboration/threads.js";

describe("thread and message store", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "mai-threads-"));
    roots.push(root);
    await initializeMaiRoot(root);
    return root;
  }

  it("creates ask threads and messages", async () => {
    const service = new ThreadService(await tempRoot());
    const { thread, message } = await service.createAsk({
      connectionId: "connection_1",
      summary: "Review this design",
      body: "Only this explicit text is shared.",
      contentType: "markdown",
      fromAgentId: "agent_a",
      toAgentId: "hub:9",
      remoteSessionId: "remote_session_1",
    });

    assert.equal(thread.schema, "mai.thread.v1");
    assert.equal(thread.connectionId, "connection_1");
    assert.equal(thread.remoteSessionId, "remote_session_1");
    assert.deepEqual(thread.messageIds, [message.id]);
    assert.equal(message.schema, "mai.message.v1");
    assert.equal(message.role, "ask");
    assert.equal(message.body, "Only this explicit text is shared.");
    assert.equal(message.contentType, "markdown");
  });

  it("appends replies to the same thread", async () => {
    const service = new ThreadService(await tempRoot());
    const ask = await service.createAsk({
      connectionId: "connection_1",
      summary: "Question",
      body: "Body",
    });
    const reply = await service.appendReply({
      threadId: ask.thread.id,
      connectionId: "connection_1",
      summary: "Answer",
      body: "Reply body",
      replyToMessageId: ask.message.id,
    });

    assert.equal(reply.message.role, "reply");
    assert.equal(reply.message.replyToMessageId, ask.message.id);
    assert.deepEqual(reply.thread.messageIds, [ask.message.id, reply.message.id]);
    assert.equal((await service.listMessages(ask.thread.id)).length, 2);
    assert.equal((await service.listThreads()).length, 1);
  });

  it("stores path-looking text as explicit message text without reading files", async () => {
    const service = new ThreadService(await tempRoot());
    const pathLikeText = "Please inspect C:/private/secret.txt";
    const { message } = await service.createAsk({
      connectionId: "connection_1",
      summary: "Path declaration",
      body: pathLikeText,
      contentType: "text",
    });

    assert.equal(message.body, pathLikeText);
    assert.equal(JSON.stringify(message).includes("contents of secret"), false);
  });
});
