import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HubAdapter } from "../src/adapters/hub.js";
import { ClawCronyAdapter } from "../src/adapters/claw-crony.js";
import { LegacyMaiAdapter } from "../src/adapters/legacy-mai.js";
import { A2aTransport } from "../src/transports/a2a.js";
import { McpTransport } from "../src/transports/mcp.js";
import { HttpActionTransport } from "../src/transports/http-action.js";
import { HubRelayTransport } from "../src/transports/hub-relay.js";
import { LocalLiveTransport } from "../src/transports/local-live.js";

describe("adapter and transport stubs", () => {
  it("do not perform external work in Phase 1", async () => {
    await assert.rejects(() => new HubAdapter().assertUnavailable(), /must not perform network calls/);
    await assert.rejects(() => new ClawCronyAdapter().assertUnavailable(), /must not call claw-crony/);
    await assert.rejects(() => new LegacyMaiAdapter().assertUnavailable(), /must not read old MAI records/);
    await assert.rejects(() => new A2aTransport().send(), /must not perform network calls/);
    await assert.rejects(() => new McpTransport().callTool(), /must not invoke external MCP providers/);
    await assert.rejects(() => new HttpActionTransport().call(), /must not perform HTTP calls/);
    await assert.rejects(() => new HubRelayTransport().relay(), /must not relay messages/);
    await assert.rejects(() => new LocalLiveTransport().send(), /reserved for a later phase/);
  });
});
