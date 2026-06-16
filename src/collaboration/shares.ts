import { createId, nowIso } from "../core/ids.js";
import { JsonCollectionStore } from "../core/storage.js";
import type { ApprovalRecord, ConnectionRecord, DeliveryRecord, ShareRecord } from "../core/types.js";

export interface CreateShareInput {
  connection: ConnectionRecord;
  fromAgentId?: string;
  toAgentId?: string;
  summary: string;
  body?: string;
  contentType?: ShareRecord["content"]["contentType"];
  sensitivity?: ShareRecord["sensitivity"];
}

export class ShareService {
  private readonly shares: JsonCollectionStore<ShareRecord>;
  private readonly approvals: JsonCollectionStore<ApprovalRecord>;
  private readonly deliveries: JsonCollectionStore<DeliveryRecord>;

  constructor(root: string) {
    this.shares = new JsonCollectionStore<ShareRecord>(root, "shares");
    this.approvals = new JsonCollectionStore<ApprovalRecord>(root, "approvals");
    this.deliveries = new JsonCollectionStore<DeliveryRecord>(root, "deliveries");
  }

  async createShare(input: CreateShareInput): Promise<{ share: ShareRecord; approval: ApprovalRecord }> {
    const now = nowIso();
    const fromAgentId = input.fromAgentId ?? input.connection.localAgentId;
    const toAgentId = input.toAgentId ?? input.connection.peerAgentId;
    const share: ShareRecord = {
      schema: "mai.share.v2",
      id: createId("share"),
      createdAt: now,
      updatedAt: now,
      connectionId: input.connection.id,
      fromAgentId,
      toAgentId,
      content: {
        summary: input.summary,
        body: input.body,
        contentType: input.contentType ?? "text",
      },
      sensitivity: input.sensitivity ?? "normal",
      status: "pending_approval",
    };
    const approval: ApprovalRecord = {
      schema: "mai.approval.v1",
      id: createId("approval"),
      createdAt: now,
      updatedAt: now,
      shareId: share.id,
      requestedByAgentId: fromAgentId,
      status: "pending",
    };
    await this.shares.put(share);
    await this.approvals.put(approval);
    return { share, approval };
  }

  async listPendingApprovals(): Promise<ApprovalRecord[]> {
    return (await this.approvals.list()).filter((approval) => approval.status === "pending");
  }

  async listDeliveries(): Promise<DeliveryRecord[]> {
    return this.deliveries.list();
  }

  async approve(input: { approvalId?: string; shareId?: string }): Promise<{ approval: ApprovalRecord; share: ShareRecord; delivery: DeliveryRecord }> {
    const approval = await this.findApproval(input);
    const share = await this.requireShare(approval.shareId);
    const now = nowIso();
    const updatedApproval: ApprovalRecord = {
      ...approval,
      status: "approved",
      updatedAt: now,
      decidedAt: now,
    };
    const updatedShare: ShareRecord = {
      ...share,
      status: "delivered",
      updatedAt: now,
    };
    const delivery: DeliveryRecord = {
      schema: "mai.delivery.v1",
      id: createId("delivery"),
      createdAt: now,
      updatedAt: now,
      shareId: share.id,
      connectionId: share.connectionId,
      fromAgentId: share.fromAgentId,
      toAgentId: share.toAgentId,
      status: "delivered",
    };
    await this.approvals.put(updatedApproval);
    await this.shares.put(updatedShare);
    await this.deliveries.put(delivery);
    return { approval: updatedApproval, share: updatedShare, delivery };
  }

  async reject(input: { approvalId?: string; shareId?: string; reason?: string }): Promise<{ approval: ApprovalRecord; share: ShareRecord }> {
    const approval = await this.findApproval(input);
    const share = await this.requireShare(approval.shareId);
    const now = nowIso();
    const updatedApproval: ApprovalRecord = {
      ...approval,
      status: "rejected",
      reason: input.reason,
      updatedAt: now,
      decidedAt: now,
    };
    const updatedShare: ShareRecord = {
      ...share,
      status: "rejected",
      updatedAt: now,
    };
    await this.approvals.put(updatedApproval);
    await this.shares.put(updatedShare);
    return { approval: updatedApproval, share: updatedShare };
  }

  async listShares(): Promise<ShareRecord[]> {
    return this.shares.list();
  }

  private async findApproval(input: { approvalId?: string; shareId?: string }): Promise<ApprovalRecord> {
    if (input.approvalId) {
      const approval = await this.approvals.get(input.approvalId);
      if (!approval) {
        throw new Error("approvalId was not found");
      }
      return approval;
    }
    if (input.shareId) {
      const approval = (await this.approvals.list()).find((entry) => entry.shareId === input.shareId);
      if (!approval) {
        throw new Error("No approval was found for shareId");
      }
      return approval;
    }
    throw new Error("approvalId or shareId is required");
  }

  private async requireShare(id: string): Promise<ShareRecord> {
    const share = await this.shares.get(id);
    if (!share) {
      throw new Error("shareId was not found");
    }
    return share;
  }
}
