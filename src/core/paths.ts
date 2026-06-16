import path from "node:path";
import { mkdir } from "node:fs/promises";
import type { InitResult } from "./types.js";

export const MAI_DIRECTORIES = [
  "agents",
  "connections",
  "shares",
  "approvals",
  "deliveries",
  "tasks",
  "threads",
  "messages",
  "remote-envelopes",
  "remote-deliveries",
  "replay",
  "results",
  "validations",
  "sessions",
  "memory",
  "tmp",
] as const;

export function resolveMaiRoot(root?: string, cwd = process.cwd()): string {
  const configured = root?.trim() || ".mai";
  return path.resolve(cwd, configured);
}

export function assertInsideRoot(root: string, target: string): void {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  const relative = path.relative(resolvedRoot, resolvedTarget);
  if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
    return;
  }
  throw new Error(`Path escapes MAI root: ${resolvedTarget}`);
}

export function rootPath(root: string, ...segments: string[]): string {
  const target = path.join(root, ...segments);
  assertInsideRoot(root, target);
  return target;
}

export async function initializeMaiRoot(root: string): Promise<InitResult> {
  const resolved = path.resolve(root);
  const createdDirectories: string[] = [];
  await mkdir(resolved, { recursive: true });
  for (const dir of MAI_DIRECTORIES) {
    const target = rootPath(resolved, dir);
    await mkdir(target, { recursive: true });
    createdDirectories.push(target);
  }
  return { root: resolved, createdDirectories };
}
