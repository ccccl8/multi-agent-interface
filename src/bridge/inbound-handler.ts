import { AuditStore } from "../core/audit.js";
import { RemoteDeliveryStore } from "./delivery-store.js";
import { RemoteEnvelopeStore, assertSafeEnvelopePayload, type RemoteEnvelopeRecord } from "./envelope.js";
import { evaluateInboundEnvelope } from "./inbound-policy.js";
import { ThreadService, type MessageContentType, type ThreadRecord } from "../collaboration/threads.js";
import { SessionStore } from "../connection/session-store.js";
import type { ConnectionRecord } from "../core/types.js";
import { ReplayGuard } from "../security/replay-guard.js";
import { verifyRemoteEnvelopeAuth, type SignedRemoteEnvelope } from "../security/session-auth.js";

export interface InboundReceipt {
  ok: boolean;
  status: "received" | "duplicate" | "rejected";
  envelopeId: string;
  connectionId?: string;
  threadId?: string;
  messageId?: string;
  deliveryId?: string;
  error?: string;
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function contentType(value: unknown): MessageContentType {
  const text = stringField(value);
  return text === "markdown" || text === "json" || text === "code" || text === "diff" ? text : "text";
}

async function resolveLocalConnection(root: string, envelope: RemoteEnvelopeRecord): Promise<ConnectionRecord | null> {
  const store = new SessionStore(root);
  const direct = await store.get(envelope.connectionId);
  if (direct) {
    return direct;
  }
  const connections = await store.list();
  return connections.find((connection) => {
    const metadata = connection.metadata ?? {};
    return metadata.remoteConnectionId === envelope.connectionId
      || (typeof envelope.sessionId === "string" && metadata.remoteSessionId === envelope.sessionId);
  }) ?? null;
}

function expectedSigningPublicKey(connection: ConnectionRecord): string | undefined {
  const remote = connection.metadata?.remote;
  if (remote && typeof remote === "object") {
    const descriptor = (remote as { descriptor?: unknown }).descriptor;
    if (descriptor && typeof descriptor === "object") {
      const publicKeys = (descriptor as { publicKeys?: unknown }).publicKeys;
      if (publicKeys && typeof publicKeys === "object") {
        const signing = (publicKeys as { signing?: unknown }).signing;
        return typeof signing === "string" ? signing : undefined;
      }
    }
  }
  return typeof connection.metadata?.remoteSigningPublicKey === "string"
    ? connection.metadata.remoteSigningPublicKey
    : undefined;
}

function payloadText(envelope: RemoteEnvelopeRecord): {
  summary: string;
  body?: string;
  contentType: MessageContentType;
  replyToMessageId?: string;
} {
  return {
    summary: stringField(envelope.payload.summary) ?? `${envelope.type} from remote peer`,
    body: stringField(envelope.payload.body),
    contentType: contentType(envelope.payload.contentType),
    replyToMessageId: stringField(envelope.payload.replyToMessageId),
  };
}

function remoteThreadMatch(thread: ThreadRecord, envelope: RemoteEnvelopeRecord): boolean {
  return thread.id === envelope.threadId || thread.metadata?.remoteThreadId === envelope.threadId;
}

export async function handleInboundEnvelope(root: string, envelope: SignedRemoteEnvelope): Promise<InboundReceipt> {
  if (envelope.schema !== "mai.remote_envelope.v1") {
    return { ok: false, status: "rejected", envelopeId: envelope.id ?? "(missing)", error: "invalid envelope schema" };
  }
  const existing = await new RemoteEnvelopeStore(root).get(envelope.id);
  if (existing) {
    return { ok: true, status: "duplicate", envelopeId: envelope.id };
  }

  try {
    assertSafeEnvelopePayload(envelope.payload);
  } catch (error) {
    return { ok: false, status: "rejected", envelopeId: envelope.id, error: error instanceof Error ? error.message : String(error) };
  }
  const policyEnvelope: RemoteEnvelopeRecord = { ...envelope, direction: "inbound" };
  const policy = evaluateInboundEnvelope(policyEnvelope);
  if (!policy.allowed) {
    return { ok: false, status: "rejected", envelopeId: envelope.id, error: policy.reason };
  }

  const connection = await resolveLocalConnection(root, envelope);
  if (!connection) {
    return { ok: false, status: "rejected", envelopeId: envelope.id, error: "connection linkage was not found" };
  }
  const auth = verifyRemoteEnvelopeAuth(envelope, { expectedSigningPublicKey: expectedSigningPublicKey(connection) });
  if (!auth.ok) {
    return { ok: false, status: "rejected", envelopeId: envelope.id, connectionId: connection.id, error: auth.error };
  }
  const replay = await new ReplayGuard(root).remember(connection.id, auth.nonce, envelope.auth?.expiresAt);
  if (!replay.ok) {
    return { ok: false, status: "rejected", envelopeId: envelope.id, connectionId: connection.id, error: replay.error };
  }

  const inboundEnvelope: RemoteEnvelopeRecord = {
    ...envelope,
    direction: "inbound",
    connectionId: connection.id,
    sessionId: typeof connection.metadata?.remoteSessionId === "string" ? connection.metadata.remoteSessionId : envelope.sessionId,
  };
  await new RemoteEnvelopeStore(root).put(inboundEnvelope);
  const text = payloadText(envelope);
  const threads = new ThreadService(root);
  let thread: ThreadRecord;
  let messageId: string;

  if (envelope.type === "message.reply") {
    const existingThread = (await threads.listThreads()).find((candidate) => remoteThreadMatch(candidate, envelope));
    if (existingThread) {
      const result = await threads.appendReply({
        threadId: existingThread.id,
        connectionId: connection.id,
        summary: text.summary,
        body: text.body,
        contentType: text.contentType,
        fromAgentId: envelope.fromAgentId,
        toAgentId: envelope.toAgentId,
        replyToMessageId: text.replyToMessageId,
        metadata: {
          remoteThreadId: envelope.threadId,
          remoteMessageId: envelope.messageId,
          remoteEnvelopeId: envelope.id,
        },
      });
      thread = result.thread;
      messageId = result.message.id;
    } else {
      const result = await threads.createAsk({
        connectionId: connection.id,
        title: text.summary,
        summary: text.summary,
        body: text.body,
        contentType: text.contentType,
        fromAgentId: envelope.fromAgentId,
        toAgentId: envelope.toAgentId,
        remoteSessionId: inboundEnvelope.sessionId,
        metadata: {
          mirroredFromReply: true,
          remoteThreadId: envelope.threadId,
          remoteMessageId: envelope.messageId,
          remoteEnvelopeId: envelope.id,
        },
      });
      thread = result.thread;
      messageId = result.message.id;
    }
  } else {
    const result = await threads.createAsk({
      connectionId: connection.id,
      title: text.summary,
      summary: text.summary,
      body: text.body,
      contentType: text.contentType,
      fromAgentId: envelope.fromAgentId,
      toAgentId: envelope.toAgentId,
      remoteSessionId: inboundEnvelope.sessionId,
      metadata: {
        remoteThreadId: envelope.threadId,
        remoteMessageId: envelope.messageId,
        remoteEnvelopeId: envelope.id,
      },
    });
    thread = result.thread;
    messageId = result.message.id;
  }

  const delivery = await new RemoteDeliveryStore(root).create({
    envelopeId: inboundEnvelope.id,
    connectionId: connection.id,
    sessionId: inboundEnvelope.sessionId,
    direction: "inbound",
    status: "received",
    transport: "http-receiver",
    metadata: {
      remoteConnectionId: envelope.connectionId,
      remoteThreadId: envelope.threadId,
      remoteMessageId: envelope.messageId,
    },
  });
  await new AuditStore(root).append({
    type: "remote.envelope.received",
    actor: envelope.fromAgentId,
    target: envelope.toAgentId,
    summary: `Received remote envelope ${envelope.id}`,
    details: {
      envelopeId: envelope.id,
      connectionId: connection.id,
      threadId: thread.id,
      messageId,
      deliveryId: delivery.id,
      envelopeType: envelope.type,
    },
  });

  return {
    ok: true,
    status: "received",
    envelopeId: envelope.id,
    connectionId: connection.id,
    threadId: thread.id,
    messageId,
    deliveryId: delivery.id,
  };
}
