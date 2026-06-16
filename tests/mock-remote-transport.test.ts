import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRemoteEnvelope } from "../src/bridge/envelope.js";
import { MockRemoteTransport } from "../src/transports/mock-remote.js";
import { PendingRemoteTransport } from "../src/transports/remote-transport.js";

describe("mock remote transport", () => {
  const envelope = buildRemoteEnvelope({
    type: "message.ask",
    connectionId: "connection_1",
    payload: { summary: "hello" },
  });

  it("sends envelopes successfully without real network", async () => {
    const transport = new MockRemoteTransport("success");
    const result = await transport.send(envelope);
    assert.equal(result.ok, true);
    assert.equal(result.status, "delivered");
    assert.equal(result.transport, "mock-remote");
    assert.deepEqual(transport.sent, [envelope]);
  });

  it("returns failed results for mock failures", async () => {
    const transport = new MockRemoteTransport("failure");
    const result = await transport.send(envelope);
    assert.equal(result.ok, false);
    assert.equal(result.status, "failed");
    assert.match(result.error ?? "", /mock remote delivery failed/);
  });

  it("keeps unsupported real transports pending in Phase 4", async () => {
    const transport = new PendingRemoteTransport("a2a-session");
    const result = await transport.send(envelope);
    assert.equal(result.ok, false);
    assert.equal(result.status, "pending");
    assert.match(result.error ?? "", /not enabled in Phase 4/);
  });
});
