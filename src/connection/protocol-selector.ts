import type { CollaborationMode } from "../core/types.js";

export interface ProtocolSelection {
  mode: CollaborationMode;
  protocol: string;
  reason: string;
}

export function selectProtocol(availableModes: CollaborationMode[], preferred?: CollaborationMode): ProtocolSelection {
  if (preferred && availableModes.includes(preferred)) {
    return { mode: preferred, protocol: preferred, reason: "preferred mode is available" };
  }
  if (availableModes.includes("local-records")) {
    return { mode: "local-records", protocol: "local-records", reason: "local-records is available for Phase 1" };
  }
  throw new Error("No supported collaboration mode is available");
}
