import { createId, nowIso } from "../core/ids.js";
import { JsonCollectionStore } from "../core/storage.js";
import type { ResultRecord, TaskRecord, ValidationRecord } from "../core/types.js";

export interface CreateTaskInput {
  title: string;
  description: string;
  ownerAgentId?: string;
  connectionId?: string;
  priority?: TaskRecord["priority"];
}

export interface UpdateTaskInput {
  taskId: string;
  status?: TaskRecord["status"];
  ownerAgentId?: string;
  priority?: TaskRecord["priority"];
  links?: string[];
}

export class WorkRecordService {
  private readonly tasks: JsonCollectionStore<TaskRecord>;
  private readonly results: JsonCollectionStore<ResultRecord>;
  private readonly validations: JsonCollectionStore<ValidationRecord>;

  constructor(root: string) {
    this.tasks = new JsonCollectionStore<TaskRecord>(root, "tasks");
    this.results = new JsonCollectionStore<ResultRecord>(root, "results");
    this.validations = new JsonCollectionStore<ValidationRecord>(root, "validations");
  }

  async createTask(input: CreateTaskInput): Promise<TaskRecord> {
    const now = nowIso();
    const task: TaskRecord = {
      schema: "mai.task.v2",
      id: createId("task"),
      createdAt: now,
      updatedAt: now,
      title: input.title,
      description: input.description,
      ownerAgentId: input.ownerAgentId,
      connectionId: input.connectionId,
      priority: input.priority ?? "normal",
      status: "open",
    };
    return this.tasks.put(task);
  }

  async updateTask(input: UpdateTaskInput): Promise<TaskRecord> {
    const existing = await this.tasks.get(input.taskId);
    if (!existing) {
      throw new Error("taskId was not found");
    }
    const updated: TaskRecord = {
      ...existing,
      status: input.status ?? existing.status,
      ownerAgentId: input.ownerAgentId ?? existing.ownerAgentId,
      priority: input.priority ?? existing.priority,
      links: input.links ?? existing.links,
      updatedAt: nowIso(),
    };
    return this.tasks.put(updated);
  }

  async publishResult(input: {
    taskId?: string;
    connectionId?: string;
    summary: string;
    artifactPath?: string;
    contentHash?: string;
  }): Promise<ResultRecord> {
    const now = nowIso();
    const result: ResultRecord = {
      schema: "mai.result.v2",
      id: createId("result"),
      createdAt: now,
      updatedAt: now,
      taskId: input.taskId,
      connectionId: input.connectionId,
      summary: input.summary,
      artifactPath: input.artifactPath,
      contentHash: input.contentHash,
    };
    return this.results.put(result);
  }

  async submitValidation(input: {
    resultId?: string;
    taskId?: string;
    status: ValidationRecord["status"];
    summary: string;
  }): Promise<ValidationRecord> {
    const now = nowIso();
    const validation: ValidationRecord = {
      schema: "mai.validation.v2",
      id: createId("validation"),
      createdAt: now,
      updatedAt: now,
      resultId: input.resultId,
      taskId: input.taskId,
      status: input.status,
      summary: input.summary,
    };
    return this.validations.put(validation);
  }

  async listTasks(): Promise<TaskRecord[]> {
    return this.tasks.list();
  }

  async listResults(): Promise<ResultRecord[]> {
    return this.results.list();
  }

  async listValidations(): Promise<ValidationRecord[]> {
    return this.validations.list();
  }
}
