import { createId, nowIso } from "../core/ids.js";
import type { AgentRecord, ConnectionRecord } from "../core/types.js";
import { selectProtocol } from "./protocol-selector.js";
import { SessionStore } from "./session-store.js";

export class ConnectionManager {
  private readonly sessions: SessionStore;

  constructor(root: string) {
    this.sessions = new SessionStore(root);
  }

  async connect(local: AgentRecord, peer: AgentRecord): Promise<ConnectionRecord> {
    const selection = selectProtocol(peer.modes);
    const now = nowIso();
    const connection: ConnectionRecord = {
      schema: "mai.connection.v2",
      id: createId("conn"),
      createdAt: now,
      updatedAt: now,
      localAgentId: local.id,
      peerAgentId: peer.id,
      mode: selection.mode,
      protocol: selection.protocol,
      status: "active",
      metadata: { reason: selection.reason },
    };
    return this.sessions.put(connection);
  }

  list(): Promise<ConnectionRecord[]> {
    return this.sessions.list();
  }
}
