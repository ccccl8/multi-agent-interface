import { AuditStore } from "../core/audit.js";
import { RemoteDeliveryStore } from "../bridge/delivery-store.js";
import { RemoteEnvelopeStore } from "../bridge/envelope.js";
import { ConnectionManager } from "../connection/connection-manager.js";
import { AgentRegistry } from "../identity/registry.js";
import { ShareService } from "./shares.js";
import { WorkRecordService } from "./tasks.js";
import { ThreadService } from "./threads.js";
import { receiverStatus, type ReceiverStatus } from "../server/receiver.js";

export interface WorkContext {
  agents: unknown[];
  connections: unknown[];
  shares: unknown[];
  pendingApprovals: unknown[];
  deliveries: unknown[];
  tasks: unknown[];
  results: unknown[];
  validations: unknown[];
  threads: unknown[];
  messages: unknown[];
  remoteEnvelopes: unknown[];
  remoteDeliveries: unknown[];
  receiver: ReceiverStatus;
  recentAudit: unknown[];
  counts: {
    agents: number;
    connections: number;
    shares: number;
    pendingApprovals: number;
    deliveries: number;
    tasks: number;
    results: number;
    validations: number;
    threads: number;
    messages: number;
    remoteEnvelopes: number;
    remoteDeliveries: number;
    remoteDeliveriesPending: number;
    remoteDeliveriesFailed: number;
    recentAudit: number;
  };
}

export async function getWorkContext(root: string, auditLimit = 20): Promise<WorkContext> {
  const registry = new AgentRegistry(root);
  const connections = new ConnectionManager(root);
  const shares = new ShareService(root);
  const work = new WorkRecordService(root);
  const threads = new ThreadService(root);
  const envelopes = new RemoteEnvelopeStore(root);
  const remoteDeliveries = new RemoteDeliveryStore(root);
  const audit = new AuditStore(root);

  const [
    agentList,
    connectionList,
    shareList,
    pendingApprovals,
    deliveries,
    taskList,
    resultList,
    validationList,
    threadList,
    messageList,
    envelopeList,
    remoteDeliveryList,
    auditList,
  ] = await Promise.all([
    registry.list(),
    connections.list(),
    shares.listShares(),
    shares.listPendingApprovals(),
    shares.listDeliveries(),
    work.listTasks(),
    work.listResults(),
    work.listValidations(),
    threads.listThreads(),
    threads.listMessages(),
    envelopes.list(),
    remoteDeliveries.list(),
    audit.list(),
  ]);

  const recentAudit = auditList.slice(-auditLimit).reverse();
  const receiver = receiverStatus(root);
  const remoteDeliveriesPending = remoteDeliveryList.filter((delivery) => delivery.status === "pending").length;
  const remoteDeliveriesFailed = remoteDeliveryList.filter((delivery) => delivery.status === "failed").length;
  return {
    agents: agentList,
    connections: connectionList,
    shares: shareList,
    pendingApprovals,
    deliveries,
    tasks: taskList,
    results: resultList,
    validations: validationList,
    threads: threadList,
    messages: messageList,
    remoteEnvelopes: envelopeList,
    remoteDeliveries: remoteDeliveryList,
    receiver,
    recentAudit,
    counts: {
      agents: agentList.length,
      connections: connectionList.length,
      shares: shareList.length,
      pendingApprovals: pendingApprovals.length,
      deliveries: deliveries.length,
      tasks: taskList.length,
      results: resultList.length,
      validations: validationList.length,
      threads: threadList.length,
      messages: messageList.length,
      remoteEnvelopes: envelopeList.length,
      remoteDeliveries: remoteDeliveryList.length,
      remoteDeliveriesPending,
      remoteDeliveriesFailed,
      recentAudit: recentAudit.length,
    },
  };
}
