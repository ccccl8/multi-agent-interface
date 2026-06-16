import { createId, nowIso } from "../core/ids.js";
import { JsonCollectionStore } from "../core/storage.js";
import type { MaiRecord } from "../core/types.js";

export type ThreadStatus = "open" | "closed";
export type MessageRole = "ask" | "reply" | "note";
export type MessageContentType = "text" | "markdown" | "json" | "code" | "diff";

export interface ThreadRecord extends MaiRecord {
  schema: "mai.thread.v1";
  connectionId: string;
  title: string;
  status: ThreadStatus;
  messageIds: string[];
  remoteSessionId?: string;
  metadata?: Record<string, unknown>;
}

export interface MessageRecord extends MaiRecord {
  schema: "mai.message.v1";
  threadId: string;
  connectionId: string;
  role: MessageRole;
  summary: string;
  body?: string;
  contentType: MessageContentType;
  fromAgentId?: string;
  toAgentId?: string;
  replyToMessageId?: string;
  metadata?: Record<string, unknown>;
}

export interface CreateAskInput {
  connectionId: string;
  title?: string;
  summary: string;
  body?: string;
  contentType?: MessageContentType;
  fromAgentId?: string;
  toAgentId?: string;
  remoteSessionId?: string;
  metadata?: Record<string, unknown>;
}

export interface AppendReplyInput {
  threadId: string;
  connectionId: string;
  summary: string;
  body?: string;
  contentType?: MessageContentType;
  fromAgentId?: string;
  toAgentId?: string;
  replyToMessageId?: string;
  metadata?: Record<string, unknown>;
}

export interface AppendAskInput {
  threadId: string;
  connectionId: string;
  summary: string;
  body?: string;
  contentType?: MessageContentType;
  fromAgentId?: string;
  toAgentId?: string;
  metadata?: Record<string, unknown>;
}

function contentTypeOrDefault(value?: MessageContentType): MessageContentType {
  return value ?? "text";
}

function titleFrom(summary: string, fallback = "Agent conversation"): string {
  const clean = summary.trim();
  return clean ? clean.slice(0, 120) : fallback;
}

export class ThreadService {
  private readonly threads: JsonCollectionStore<ThreadRecord>;
  private readonly messages: JsonCollectionStore<MessageRecord>;

  constructor(root: string) {
    this.threads = new JsonCollectionStore<ThreadRecord>(root, "threads");
    this.messages = new JsonCollectionStore<MessageRecord>(root, "messages");
  }

  async createAsk(input: CreateAskInput): Promise<{ thread: ThreadRecord; message: MessageRecord }> {
    const now = nowIso();
    const thread: ThreadRecord = {
      schema: "mai.thread.v1",
      id: createId("thread"),
      createdAt: now,
      updatedAt: now,
      connectionId: input.connectionId,
      title: input.title?.trim() || titleFrom(input.summary),
      status: "open",
      messageIds: [],
      remoteSessionId: input.remoteSessionId,
      metadata: input.metadata,
    };
    const message = this.message({
      threadId: thread.id,
      connectionId: input.connectionId,
      role: "ask",
      summary: input.summary,
      body: input.body,
      contentType: contentTypeOrDefault(input.contentType),
      fromAgentId: input.fromAgentId,
      toAgentId: input.toAgentId,
      metadata: input.metadata,
    });
    thread.messageIds.push(message.id);
    thread.updatedAt = message.createdAt;
    await this.threads.put(thread);
    await this.messages.put(message);
    return { thread, message };
  }

  async appendReply(input: AppendReplyInput): Promise<{ thread: ThreadRecord; message: MessageRecord }> {
    const thread = await this.getThread(input.threadId);
    if (!thread) {
      throw new Error("threadId was not found");
    }
    const message = this.message({
      threadId: thread.id,
      connectionId: input.connectionId,
      role: "reply",
      summary: input.summary,
      body: input.body,
      contentType: contentTypeOrDefault(input.contentType),
      fromAgentId: input.fromAgentId,
      toAgentId: input.toAgentId,
      replyToMessageId: input.replyToMessageId,
      metadata: input.metadata,
    });
    thread.messageIds.push(message.id);
    thread.updatedAt = message.createdAt;
    await this.threads.put(thread);
    await this.messages.put(message);
    return { thread, message };
  }

  async appendAsk(input: AppendAskInput): Promise<{ thread: ThreadRecord; message: MessageRecord }> {
    const thread = await this.getThread(input.threadId);
    if (!thread) {
      throw new Error("threadId was not found");
    }
    const message = this.message({
      threadId: thread.id,
      connectionId: input.connectionId,
      role: "ask",
      summary: input.summary,
      body: input.body,
      contentType: contentTypeOrDefault(input.contentType),
      fromAgentId: input.fromAgentId,
      toAgentId: input.toAgentId,
      metadata: input.metadata,
    });
    thread.messageIds.push(message.id);
    thread.updatedAt = message.createdAt;
    await this.threads.put(thread);
    await this.messages.put(message);
    return { thread, message };
  }

  async getThread(id: string): Promise<ThreadRecord | null> {
    return this.threads.get(id);
  }

  async getMessage(id: string): Promise<MessageRecord | null> {
    return this.messages.get(id);
  }

  async listThreads(): Promise<ThreadRecord[]> {
    return this.threads.list();
  }

  async listMessages(threadId?: string): Promise<MessageRecord[]> {
    const messages = await this.messages.list();
    return threadId ? messages.filter((message) => message.threadId === threadId) : messages;
  }

  private message(input: Omit<MessageRecord, "schema" | "id" | "createdAt" | "updatedAt">): MessageRecord {
    const now = nowIso();
    return {
      schema: "mai.message.v1",
      id: createId("message"),
      createdAt: now,
      updatedAt: now,
      ...input,
    };
  }
}
