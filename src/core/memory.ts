import type { MemoryConnectionEvent } from "./types.js";
import { JsonCollectionStore } from "./storage.js";

export class MemoryStore {
  private readonly connections: JsonCollectionStore<MemoryConnectionEvent>;

  constructor(root: string) {
    this.connections = new JsonCollectionStore<MemoryConnectionEvent>(root, "memory/connection-events");
  }

  async recordConnectionEvent(event: MemoryConnectionEvent): Promise<MemoryConnectionEvent> {
    return this.connections.put(event);
  }

  async listConnectionEvents(): Promise<MemoryConnectionEvent[]> {
    return this.connections.list();
  }
}
