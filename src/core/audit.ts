import { mkdir, readFile, appendFile } from "node:fs/promises";
import path from "node:path";
import { createId, nowIso } from "./ids.js";
import { rootPath } from "./paths.js";
import type { AuditEvent } from "./types.js";

const SECRET_KEY_RE = /(token|authorization|cookie|session|secret|password|private[_-]?key|api[_-]?key)/i;

export function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSecrets);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    output[key] = SECRET_KEY_RE.test(key) ? "[redacted]" : redactSecrets(entry);
  }
  return output;
}

export class AuditStore {
  private readonly filePath: string;

  constructor(private readonly root: string) {
    this.filePath = rootPath(root, "audit.log");
  }

  async append(input: Omit<AuditEvent, "schema" | "id" | "timestamp">): Promise<AuditEvent> {
    const event: AuditEvent = {
      schema: "mai.audit.v2",
      id: createId("audit"),
      timestamp: nowIso(),
      ...input,
      details: input.details ? redactSecrets(input.details) as Record<string, unknown> : undefined,
    };
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await appendFile(this.filePath, `${JSON.stringify(event)}\n`, "utf8");
    return event;
  }

  async list(): Promise<AuditEvent[]> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      return raw.split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line) as AuditEvent);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return [];
      }
      throw error;
    }
  }
}
