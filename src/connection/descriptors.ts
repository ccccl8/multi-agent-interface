import type { CollaborationMode } from "../core/types.js";

export interface ConnectionDescriptor {
  version: "mai.connection_descriptor.v1";
  agentId: string;
  displayName: string;
  modes: CollaborationMode[];
  protocols: string[];
  metadata?: Record<string, unknown>;
}
