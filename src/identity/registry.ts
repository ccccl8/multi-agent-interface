import { createId, nowIso } from "../core/ids.js";
import { rootPath } from "../core/paths.js";
import { JsonCollectionStore, JsonDocumentStore } from "../core/storage.js";
import type { AgentRecord, RegistryRecord } from "../core/types.js";

export class AgentRegistry {
  private readonly agents: JsonCollectionStore<AgentRecord>;
  private readonly registry: JsonDocumentStore<RegistryRecord>;

  constructor(root: string) {
    this.agents = new JsonCollectionStore<AgentRecord>(root, "agents");
    this.registry = new JsonDocumentStore<RegistryRecord>(root, rootPath(root, "registry.json"), {
      schema: "mai.registry.v1",
      updatedAt: nowIso(),
      agents: [],
    });
  }

  async register(input: Pick<AgentRecord, "displayName" | "description" | "capabilities"> & Partial<AgentRecord>): Promise<AgentRecord> {
    const now = nowIso();
    const agent: AgentRecord = {
      schema: "mai.agent.v2",
      id: input.id ?? createId("agent"),
      createdAt: now,
      updatedAt: now,
      displayName: input.displayName,
      description: input.description,
      capabilities: input.capabilities ?? [],
      modes: input.modes ?? ["local-records"],
      kind: input.kind ?? "local",
      trustLevel: input.trustLevel ?? "local",
      metadata: input.metadata,
    };
    await this.agents.put(agent);
    const registry = await this.registry.read();
    if (!registry.agents.includes(agent.id)) {
      registry.agents.push(agent.id);
      registry.updatedAt = nowIso();
      await this.registry.write(registry);
    }
    return agent;
  }

  async list(): Promise<AgentRecord[]> {
    return this.agents.list();
  }

  async get(id: string): Promise<AgentRecord | null> {
    return this.agents.get(id);
  }

  async find(query?: string): Promise<AgentRecord[]> {
    const normalized = query?.trim().toLowerCase();
    const agents = await this.list();
    if (!normalized) {
      return agents;
    }
    return agents.filter((agent) => [
      agent.displayName,
      agent.description ?? "",
      ...agent.capabilities,
    ].some((value) => value.toLowerCase().includes(normalized)));
  }
}
