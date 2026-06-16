export type CollaborationMode =
  | "local-records"
  | "local-live"
  | "a2a-session"
  | "remote-mai-bridge"
  | "mcp-invocation"
  | "verified-http-action"
  | "hub-assisted-relay";

export type RecordStatus = "active" | "pending" | "approved" | "rejected" | "delivered" | "closed";

export interface MaiRecord {
  id: string;
  schema: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentRecord extends MaiRecord {
  schema: "mai.agent.v2";
  displayName: string;
  description?: string;
  capabilities: string[];
  modes: CollaborationMode[];
  kind: "local" | "remote" | "business" | "manual";
  trustLevel: "local" | "unknown" | "verified" | "official";
  metadata?: Record<string, unknown>;
}

export interface RegistryRecord {
  schema: "mai.registry.v1";
  updatedAt: string;
  agents: string[];
}

export interface ConnectionRecord extends MaiRecord {
  schema: "mai.connection.v2";
  localAgentId: string;
  peerAgentId: string;
  mode: CollaborationMode;
  status: "pending" | "active" | "blocked" | "closed";
  protocol: string;
  policyId?: string;
  metadata?: Record<string, unknown>;
}

export interface ShareRecord extends MaiRecord {
  schema: "mai.share.v2";
  connectionId: string;
  fromAgentId: string;
  toAgentId: string;
  content: {
    summary: string;
    body?: string;
    contentType: "text" | "markdown" | "json" | "code" | "diff";
  };
  sensitivity: "public" | "normal" | "sensitive";
  status: "pending_approval" | "approved" | "rejected" | "delivered";
}

export interface ApprovalRecord extends MaiRecord {
  schema: "mai.approval.v1";
  shareId: string;
  requestedByAgentId: string;
  status: "pending" | "approved" | "rejected";
  reason?: string;
  decidedAt?: string;
}

export interface DeliveryRecord extends MaiRecord {
  schema: "mai.delivery.v1";
  shareId: string;
  connectionId: string;
  fromAgentId: string;
  toAgentId: string;
  status: "delivered";
}

export interface TaskRecord extends MaiRecord {
  schema: "mai.task.v2";
  title: string;
  description: string;
  ownerAgentId?: string;
  connectionId?: string;
  status: "open" | "in_progress" | "blocked" | "completed" | "canceled";
  priority: "low" | "normal" | "high";
  links?: string[];
}

export interface ResultRecord extends MaiRecord {
  schema: "mai.result.v2";
  taskId?: string;
  connectionId?: string;
  summary: string;
  artifactPath?: string;
  contentHash?: string;
}

export interface ValidationRecord extends MaiRecord {
  schema: "mai.validation.v2";
  resultId?: string;
  taskId?: string;
  status: "passed" | "failed" | "needs_review";
  summary: string;
}

export interface MemoryConnectionEvent extends MaiRecord {
  schema: "mai.memory.connection_event.v1";
  connectionId: string;
  eventType: "created" | "closed" | "failed";
  summary: string;
}

export interface AuditEvent {
  schema: "mai.audit.v2";
  id: string;
  timestamp: string;
  type: string;
  actor?: string;
  target?: string;
  summary: string;
  details?: Record<string, unknown>;
}

export interface InitResult {
  root: string;
  createdDirectories: string[];
}
