import { randomUUID } from "node:crypto";

export function createId(prefix: string): string {
  const cleanPrefix = prefix.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
  return `${cleanPrefix || "id"}_${randomUUID()}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}
