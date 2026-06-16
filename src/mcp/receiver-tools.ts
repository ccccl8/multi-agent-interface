import { AuditStore } from "../core/audit.js";
import { initializeMaiRoot, resolveMaiRoot } from "../core/paths.js";
import { objectInput, optionalString } from "../core/validation.js";
import { RemoteDeliveryStore } from "../bridge/delivery-store.js";
import { RemoteEnvelopeStore } from "../bridge/envelope.js";
import { SessionStore } from "../connection/session-store.js";
import { HubIdentityStore } from "../identity/keyring.js";
import { signRemoteEnvelope } from "../security/session-auth.js";
import { receiverStatus, startReceiver, stopReceiver } from "../server/receiver.js";
import { HttpRemoteTransport } from "../transports/http-remote.js";
import type { McpTool } from "./server.js";

function schema(properties: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    properties,
  };
}

function optionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function endpointFromConnection(connection: { metadata?: Record<string, unknown> }): string | undefined {
  if (typeof connection.metadata?.remoteReceiverEndpoint === "string") {
    return connection.metadata.remoteReceiverEndpoint;
  }
  if (typeof connection.metadata?.receiverEndpoint === "string") {
    return connection.metadata.receiverEndpoint;
  }
  return undefined;
}

export function createReceiverTools(): McpTool[] {
  return [
    {
      name: "agent_start_receiver",
      description: "Start the local MAI HTTP receiver on localhost for real remote envelope delivery.",
      inputSchema: schema({
        root: { type: "string" },
        host: { type: "string" },
        port: { type: "number" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const receiver = await startReceiver({
          root,
          host: optionalString(payload.host) ?? "127.0.0.1",
          port: optionalNumber(payload.port),
        });
        const status = receiver.status();
        await new AuditStore(root).append({
          type: "receiver.started",
          summary: `Started MAI receiver at ${status.endpoint ?? "(pending)"}`,
          details: { endpoint: status.endpoint, host: status.host, port: status.port },
        });
        return { ok: true, receiver: status };
      },
    },
    {
      name: "agent_receiver_status",
      description: "Read local MAI receiver runtime status.",
      inputSchema: schema({ root: { type: "string" } }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        return { ok: true, receiver: receiverStatus(root) };
      },
    },
    {
      name: "agent_stop_receiver",
      description: "Stop the local MAI HTTP receiver for this MAI root.",
      inputSchema: schema({ root: { type: "string" } }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        const receiver = await stopReceiver(root);
        await new AuditStore(root).append({
          type: "receiver.stopped",
          summary: "Stopped MAI receiver",
          details: { endpoint: receiver.endpoint, host: receiver.host, port: receiver.port },
        });
        return { ok: true, receiver };
      },
    },
    {
      name: "agent_send_pending",
      description: "Retry pending outbound remote deliveries with real HTTP transport when a receiver endpoint is configured.",
      inputSchema: schema({
        root: { type: "string" },
        deliveryId: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const deliveryStore = new RemoteDeliveryStore(root);
        const envelopeStore = new RemoteEnvelopeStore(root);
        const sessionStore = new SessionStore(root);
        const identity = await new HubIdentityStore(root).loadOrCreate();
        const requestedDeliveryId = optionalString(payload.deliveryId);
        const deliveries = requestedDeliveryId
          ? (await deliveryStore.get(requestedDeliveryId) ? [await deliveryStore.get(requestedDeliveryId)] : [])
          : (await deliveryStore.list()).filter((delivery) => delivery.direction === "outbound" && delivery.status === "pending");
        const results = [];
        for (const delivery of deliveries) {
          if (!delivery || delivery.direction !== "outbound" || delivery.status !== "pending") {
            continue;
          }
          const envelope = await envelopeStore.get(delivery.envelopeId);
          const connection = await sessionStore.get(delivery.connectionId);
          if (!envelope || !connection) {
            results.push({ deliveryId: delivery.id, ok: false, error: "envelope or connection was not found" });
            continue;
          }
          const signed = envelope.auth ? envelope : signRemoteEnvelope(envelope, identity);
          if (!envelope.auth) {
            await envelopeStore.put(signed);
          }
          const transportResult = await new HttpRemoteTransport({ endpoint: endpointFromConnection(connection) }).send(signed);
          const updated = await deliveryStore.updateStatus(delivery.id, transportResult.status, transportResult.error);
          results.push({ deliveryId: delivery.id, transportResult, delivery: updated });
        }
        await new AuditStore(root).append({
          type: "remote.pending_retry",
          summary: `Retried ${results.length} pending remote deliveries`,
          details: { count: results.length, requestedDeliveryId },
        });
        return { ok: true, count: results.length, results };
      },
    },
  ];
}
