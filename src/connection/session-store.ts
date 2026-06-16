import { JsonCollectionStore } from "../core/storage.js";
import type { ConnectionRecord } from "../core/types.js";

export class SessionStore {
  private readonly connections: JsonCollectionStore<ConnectionRecord>;

  constructor(root: string) {
    this.connections = new JsonCollectionStore<ConnectionRecord>(root, "connections");
  }

  async put(connection: ConnectionRecord): Promise<ConnectionRecord> {
    return this.connections.put(connection);
  }

  async get(id: string): Promise<ConnectionRecord | null> {
    return this.connections.get(id);
  }

  async list(): Promise<ConnectionRecord[]> {
    return this.connections.list();
  }
}
