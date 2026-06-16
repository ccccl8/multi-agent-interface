import { assertSafeEnvelopePayload, type RemoteEnvelopeRecord } from "./envelope.js";

export interface InboundPolicyDecision {
  allowed: boolean;
  reason?: string;
}

const ALLOWED_INBOUND_TYPES = new Set([
  "message.ask",
  "message.reply",
  "share.ack",
]);

function payloadAction(payload: Record<string, unknown>): string {
  const action = payload.action;
  return typeof action === "string" ? action.toLowerCase() : "";
}

export function evaluateInboundEnvelope(envelope: RemoteEnvelopeRecord): InboundPolicyDecision {
  if (envelope.direction !== "inbound") {
    return { allowed: false, reason: "only inbound envelopes can be evaluated by inbound policy" };
  }
  if (!ALLOWED_INBOUND_TYPES.has(envelope.type)) {
    return { allowed: false, reason: `inbound envelope type is not allowed: ${envelope.type}` };
  }
  const action = payloadAction(envelope.payload);
  if (action.includes("approve")) {
    return { allowed: false, reason: "remote approvals are not allowed" };
  }
  if (action.includes("file") || action.includes("audit") || action.includes("memory")) {
    return { allowed: false, reason: "remote file/audit/memory access is not allowed" };
  }
  if (action.includes("provider") || action.includes("payment") || action.includes("purchase") || action.includes("booking")) {
    return { allowed: false, reason: "remote provider or high-risk action execution is not allowed" };
  }
  try {
    assertSafeEnvelopePayload(envelope.payload);
  } catch (error) {
    return { allowed: false, reason: error instanceof Error ? error.message : String(error) };
  }
  return { allowed: true };
}
