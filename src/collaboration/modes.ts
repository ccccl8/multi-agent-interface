import type { CollaborationMode } from "../core/types.js";

export const PHASE_ONE_MODE: CollaborationMode = "local-records";

export const RESERVED_MODES: CollaborationMode[] = [
  "local-live",
  "a2a-session",
  "remote-mai-bridge",
  "mcp-invocation",
  "verified-http-action",
  "hub-assisted-relay",
];
