import { createId, nowIso } from "../core/ids.js";
import { JsonCollectionStore } from "../core/storage.js";
import type { MaiRecord } from "../core/types.js";

export type RemoteDeliveryStatus = "pending" | "delivered" | "failed" | "received";

export interface RemoteDeliveryRecord extends MaiRecord {
  schema: "mai.remote_delivery.v1";
  envelopeId: string;
  connectionId: string;
  sessionId?: string;
  direction: "outbound" | "inbound";
  status: RemoteDeliveryStatus;
  transport: string;
  error?: string;
  deliveredAt?: string;
  receivedAt?: string;
  metadata?: Record<string, unknown>;
}

export interface CreateRemoteDeliveryInput {
  envelopeId: string;
  connectionId: string;
  sessionId?: string;
  direction?: "outbound" | "inbound";
  status?: RemoteDeliveryStatus;
  transport: string;
  error?: string;
  metadata?: Record<string, unknown>;
}

export class RemoteDeliveryStore {
  private readonly deliveries: JsonCollectionStore<RemoteDeliveryRecord>;

  constructor(root: string) {
    this.deliveries = new JsonCollectionStore<RemoteDeliveryRecord>(root, "remote-deliveries");
  }

  async create(input: CreateRemoteDeliveryInput): Promise<RemoteDeliveryRecord> {
    const now = nowIso();
    const status = input.status ?? "pending";
    return this.deliveries.put({
      schema: "mai.remote_delivery.v1",
      id: createId("remote_delivery"),
      createdAt: now,
      updatedAt: now,
      envelopeId: input.envelopeId,
      connectionId: input.connectionId,
      sessionId: input.sessionId,
      direction: input.direction ?? "outbound",
      status,
      transport: input.transport,
      error: input.error,
      deliveredAt: status === "delivered" ? now : undefined,
      receivedAt: status === "received" ? now : undefined,
      metadata: input.metadata,
    });
  }

  async updateStatus(id: string, status: RemoteDeliveryStatus, error?: string): Promise<RemoteDeliveryRecord> {
    const delivery = await this.get(id);
    if (!delivery) {
      throw new Error("remote delivery was not found");
    }
    const now = nowIso();
    delivery.status = status;
    delivery.error = error;
    delivery.updatedAt = now;
    if (status === "delivered") {
      delivery.deliveredAt = now;
    }
    if (status === "received") {
      delivery.receivedAt = now;
    }
    return this.deliveries.put(delivery);
  }

  async get(id: string): Promise<RemoteDeliveryRecord | null> {
    return this.deliveries.get(id);
  }

  async list(): Promise<RemoteDeliveryRecord[]> {
    return this.deliveries.list();
  }
}
