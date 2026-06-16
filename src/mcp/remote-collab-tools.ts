import { AuditStore } from "../core/audit.js";
import { initializeMaiRoot, resolveMaiRoot } from "../core/paths.js";
import { objectInput, optionalString, requireString } from "../core/validation.js";
import { RemoteDeliveryStore } from "../bridge/delivery-store.js";
import { RemoteEnvelopeStore, buildRemoteEnvelope } from "../bridge/envelope.js";
import { ThreadService, type MessageContentType } from "../collaboration/threads.js";
import { RemoteSessionStore } from "../connection/remote-session-store.js";
import { SessionStore } from "../connection/session-store.js";
import { HubIdentityStore } from "../identity/keyring.js";
import { signRemoteEnvelope, type SignedRemoteEnvelope } from "../security/session-auth.js";
import { HttpRemoteTransport } from "../transports/http-remote.js";
import { MockRemoteTransport } from "../transports/mock-remote.js";
import { PendingRemoteTransport, type RemoteTransport, type RemoteTransportResult } from "../transports/remote-transport.js";
import type { McpTool } from "./server.js";

function schema(properties: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    properties,
  };
}

function contentType(value: unknown): MessageContentType {
  const text = optionalString(value);
  return text === "markdown" || text === "json" || text === "code" || text === "diff" ? text : "text";
}

function mockMode(value: unknown): "success" | "failure" {
  return optionalString(value) === "failure" ? "failure" : "success";
}

function deliveryMode(value: unknown): "mock" | "real" | "pending" | undefined {
  const mode = optionalString(value);
  return mode === "mock" || mode === "real" || mode === "pending" ? mode : undefined;
}

function peerAgentId(connection: { localAgentId: string; peerAgentId: string }, fromAgentId?: string): string {
  return fromAgentId && fromAgentId === connection.peerAgentId ? connection.localAgentId : connection.peerAgentId;
}

function remoteEndpoint(connection: { metadata?: Record<string, unknown> }): string | undefined {
  if (typeof connection.metadata?.remoteReceiverEndpoint === "string") {
    return connection.metadata.remoteReceiverEndpoint;
  }
  if (typeof connection.metadata?.receiverEndpoint === "string") {
    return connection.metadata.receiverEndpoint;
  }
  const remote = connection.metadata?.remote;
  if (remote && typeof remote === "object") {
    const descriptor = (remote as { descriptor?: unknown }).descriptor;
    if (descriptor && typeof descriptor === "object") {
      const endpoints = (descriptor as { endpoints?: unknown }).endpoints;
      if (Array.isArray(endpoints)) {
        const endpoint = endpoints.find((candidate) => {
          if (!candidate || typeof candidate !== "object") {
            return false;
          }
          const protocol = (candidate as { protocol?: unknown }).protocol;
          return protocol === "remote-mai-bridge" || protocol === "a2a";
        }) as { url?: unknown } | undefined;
        if (typeof endpoint?.url === "string") {
          return endpoint.url.endsWith("/mai/envelope")
            ? endpoint.url
            : `${endpoint.url.replace(/\/$/, "")}/mai/envelope`;
        }
      }
    }
  }
  return undefined;
}

function transportFor(
  protocol: string,
  mode: "mock" | "real" | "pending",
  mockDeliveryMode: "success" | "failure",
  endpoint?: string,
): RemoteTransport {
  if (mode === "real") {
    if (protocol === "remote-mai-bridge" || protocol === "a2a" || protocol === "a2a-session") {
      return new HttpRemoteTransport({ endpoint });
    }
    return new PendingRemoteTransport(protocol);
  }
  if (mode === "mock" && protocol === "remote-mai-bridge") {
    return new MockRemoteTransport(mockDeliveryMode);
  }
  return new PendingRemoteTransport(protocol);
}

async function signForRealDelivery(root: string, envelope: SignedRemoteEnvelope, mode: "mock" | "real" | "pending"): Promise<SignedRemoteEnvelope> {
  if (mode !== "real") {
    return envelope;
  }
  return signRemoteEnvelope(envelope, await new HubIdentityStore(root).loadOrCreate());
}

async function createDeliveryForResult(input: {
  root: string;
  envelopeId: string;
  connectionId: string;
  sessionId?: string;
  transportResult: RemoteTransportResult;
}) {
  return new RemoteDeliveryStore(input.root).create({
    envelopeId: input.envelopeId,
    connectionId: input.connectionId,
    sessionId: input.sessionId,
    transport: input.transportResult.transport,
    status: input.transportResult.status,
    error: input.transportResult.error,
    metadata: { remoteId: input.transportResult.remoteId },
  });
}

export function createRemoteCollabTools(): McpTool[] {
  return [
    {
      name: "agent_ask",
      description: "Ask a connected local or remote agent by creating a thread, message, envelope, and delivery record.",
      inputSchema: schema({
        root: { type: "string" },
        connectionId: { type: "string" },
        threadId: { type: "string" },
        summary: { type: "string" },
        body: { type: "string" },
        contentType: { type: "string" },
        fromAgentId: { type: "string" },
        deliveryMode: { type: "string", description: "mock, real, or pending. Defaults to mock for remote-mai-bridge and pending for other protocols." },
        mockDeliveryMode: { type: "string", description: "Test-only: success or failure for mock remote transport." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const connectionId = requireString(payload.connectionId, "connectionId");
        const connection = await new SessionStore(root).get(connectionId);
        if (!connection) {
          throw new Error("connectionId was not found");
        }
        const remoteSessionId = typeof connection.metadata?.remoteSessionId === "string"
          ? connection.metadata.remoteSessionId
          : undefined;
        const remoteSession = remoteSessionId ? await new RemoteSessionStore(root).get(remoteSessionId) : null;
        const fromAgentId = optionalString(payload.fromAgentId) ?? connection.localAgentId;
        const toAgentId = peerAgentId(connection, fromAgentId);
        const threads = new ThreadService(root);
        const threadId = optionalString(payload.threadId);
        const result = threadId
          ? await threads.appendAsk({
              threadId,
              connectionId,
              summary: requireString(payload.summary, "summary"),
              body: optionalString(payload.body),
              contentType: contentType(payload.contentType),
              fromAgentId,
              toAgentId,
              metadata: { remoteSessionId },
            })
          : await threads.createAsk({
              connectionId,
              summary: requireString(payload.summary, "summary"),
              body: optionalString(payload.body),
              contentType: contentType(payload.contentType),
              fromAgentId,
              toAgentId,
              remoteSessionId,
              metadata: { remoteSessionId },
            });
        let envelope = buildRemoteEnvelope({
          type: "message.ask",
          connectionId,
          sessionId: remoteSessionId,
          threadId: result.thread.id,
          messageId: result.message.id,
          fromAgentId,
          toAgentId,
          payload: {
            summary: result.message.summary,
            body: result.message.body,
            contentType: result.message.contentType,
          },
        }) as SignedRemoteEnvelope;
        const selectedDeliveryMode = deliveryMode(payload.deliveryMode)
          ?? (connection.protocol === "remote-mai-bridge" ? "mock" : "pending");
        envelope = await signForRealDelivery(root, envelope, selectedDeliveryMode);
        await new RemoteEnvelopeStore(root).put(envelope);
        const transport = transportFor(
          connection.protocol,
          selectedDeliveryMode,
          mockMode(payload.mockDeliveryMode),
          remoteEndpoint(connection),
        );
        const transportResult = await transport.send(envelope);
        const delivery = await createDeliveryForResult({
          root,
          envelopeId: envelope.id,
          connectionId,
          sessionId: remoteSession?.id ?? remoteSessionId,
          transportResult,
        });
        await new AuditStore(root).append({
          type: "remote.ask.created",
          actor: fromAgentId,
          target: toAgentId,
          summary: `Created remote ask ${result.message.id}`,
          details: {
            connectionId,
            threadId: result.thread.id,
            messageId: result.message.id,
            envelopeId: envelope.id,
            deliveryId: delivery.id,
            deliveryStatus: delivery.status,
            protocol: connection.protocol,
            deliveryMode: selectedDeliveryMode,
          },
        });
        return { ok: true, thread: result.thread, message: result.message, envelope, delivery, transportResult };
      },
    },
    {
      name: "agent_reply",
      description: "Reply in an existing collaboration thread and create a reply envelope/delivery record.",
      inputSchema: schema({
        root: { type: "string" },
        threadId: { type: "string" },
        messageId: { type: "string" },
        summary: { type: "string" },
        body: { type: "string" },
        contentType: { type: "string" },
        fromAgentId: { type: "string" },
        deliveryMode: { type: "string", description: "mock, real, or pending. Defaults to mock for remote-mai-bridge and pending for other protocols." },
        mockDeliveryMode: { type: "string", description: "Test-only: success or failure for mock remote transport." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const threads = new ThreadService(root);
        const replyToMessageId = optionalString(payload.messageId);
        const sourceMessage = replyToMessageId ? await threads.getMessage(replyToMessageId) : null;
        const threadId = optionalString(payload.threadId) ?? sourceMessage?.threadId;
        if (!threadId) {
          throw new Error("threadId or messageId is required");
        }
        const thread = await threads.getThread(threadId);
        if (!thread) {
          throw new Error("threadId was not found");
        }
        const connection = await new SessionStore(root).get(thread.connectionId);
        if (!connection) {
          throw new Error("thread connection was not found");
        }
        const remoteSessionId = typeof connection.metadata?.remoteSessionId === "string"
          ? connection.metadata.remoteSessionId
          : thread.remoteSessionId;
        const remoteSession = remoteSessionId ? await new RemoteSessionStore(root).get(remoteSessionId) : null;
        const fromAgentId = optionalString(payload.fromAgentId) ?? connection.localAgentId;
        const toAgentId = peerAgentId(connection, fromAgentId);
        const result = await threads.appendReply({
          threadId: thread.id,
          connectionId: connection.id,
          summary: requireString(payload.summary, "summary"),
          body: optionalString(payload.body),
          contentType: contentType(payload.contentType),
          fromAgentId,
          toAgentId,
          replyToMessageId,
          metadata: { remoteSessionId },
        });
        const outboundThreadId = typeof result.thread.metadata?.remoteThreadId === "string"
          ? result.thread.metadata.remoteThreadId
          : result.thread.id;
        let envelope = buildRemoteEnvelope({
          type: "message.reply",
          connectionId: connection.id,
          sessionId: remoteSessionId,
          threadId: outboundThreadId,
          messageId: result.message.id,
          fromAgentId,
          toAgentId,
          payload: {
            summary: result.message.summary,
            body: result.message.body,
            contentType: result.message.contentType,
            replyToMessageId,
          },
        }) as SignedRemoteEnvelope;
        const selectedDeliveryMode = deliveryMode(payload.deliveryMode)
          ?? (connection.protocol === "remote-mai-bridge" ? "mock" : "pending");
        envelope = await signForRealDelivery(root, envelope, selectedDeliveryMode);
        await new RemoteEnvelopeStore(root).put(envelope);
        const transport = transportFor(
          connection.protocol,
          selectedDeliveryMode,
          mockMode(payload.mockDeliveryMode),
          remoteEndpoint(connection),
        );
        const transportResult = await transport.send(envelope);
        const delivery = await createDeliveryForResult({
          root,
          envelopeId: envelope.id,
          connectionId: connection.id,
          sessionId: remoteSession?.id ?? remoteSessionId,
          transportResult,
        });
        await new AuditStore(root).append({
          type: "remote.reply.created",
          actor: fromAgentId,
          target: toAgentId,
          summary: `Created remote reply ${result.message.id}`,
          details: {
            connectionId: connection.id,
            threadId: result.thread.id,
            messageId: result.message.id,
            envelopeId: envelope.id,
            deliveryId: delivery.id,
            deliveryStatus: delivery.status,
            protocol: connection.protocol,
            deliveryMode: selectedDeliveryMode,
          },
        });
        return { ok: true, thread: result.thread, message: result.message, envelope, delivery, transportResult };
      },
    },
  ];
}
