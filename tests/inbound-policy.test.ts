import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRemoteEnvelope } from "../src/bridge/envelope.js";
import type { RemoteEnvelopeRecord } from "../src/bridge/envelope.js";
import { evaluateInboundEnvelope } from "../src/bridge/inbound-policy.js";

function inbound(payload: Record<string, unknown>, type: "message.ask" | "message.reply" | "share.ack" = "message.reply") {
  return buildRemoteEnvelope({
    type,
    direction: "inbound",
    connectionId: "connection_1",
    payload,
  });
}

function rawInbound(payload: Record<string, unknown>, type: "message.ask" | "message.reply" | "share.ack" = "message.reply"): RemoteEnvelopeRecord {
  return {
    schema: "mai.remote_envelope.v1",
    id: "remote_envelope_test",
    createdAt: "2026-06-17T00:00:00Z",
    updatedAt: "2026-06-17T00:00:00Z",
    type,
    direction: "inbound",
    connectionId: "connection_1",
    contentHash: "sha256:test",
    payload,
  };
}

describe("remote inbound policy", () => {
  it("allows safe ask, reply, and ack envelopes", () => {
    assert.equal(evaluateInboundEnvelope(inbound({ summary: "hello" }, "message.ask")).allowed, true);
    assert.equal(evaluateInboundEnvelope(inbound({ summary: "reply" }, "message.reply")).allowed, true);
    assert.equal(evaluateInboundEnvelope(inbound({ shareId: "share_1", status: "received" }, "share.ack")).allowed, true);
  });

  it("rejects remote approval attempts", () => {
    const decision = evaluateInboundEnvelope(rawInbound({ action: "approve pending share" }));
    assert.equal(decision.allowed, false);
    assert.match(decision.reason ?? "", /approval|approve/i);
  });

  it("rejects remote file, audit, and memory access", () => {
    for (const action of ["read file", "read audit", "read memory"]) {
      const decision = evaluateInboundEnvelope(rawInbound({ action }));
      assert.equal(decision.allowed, false);
    }
  });

  it("rejects provider or high-risk action execution", () => {
    for (const action of ["provider action", "payment", "purchase", "booking"]) {
      const decision = evaluateInboundEnvelope(rawInbound({ action }));
      assert.equal(decision.allowed, false);
    }
  });

  it("rejects unsafe payload fields", () => {
    assert.throws(() => inbound({ privateKey: "secret" }), /Unsafe remote envelope payload/);
  });
});
