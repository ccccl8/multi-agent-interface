import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toMaiAgentView } from "../src/discovery/views.js";
import { extractProviderActions, listProviderViews, toProviderView } from "../src/hub/provider-catalog.js";
import type { HubAgentDto } from "../src/hub/types.js";

function providerFixture(): HubAgentDto {
  return {
    id: 10,
    name: "Tencent Delivery Advisor",
    description: "Low-risk advisor",
    skills: ["tencent_delivery", "tool_use"],
    status: "active",
    presenceStatus: "online",
    clientId: "official.tencent-delivery-advisor",
    official: true,
    verified: true,
    operatorName: "OpenClaw",
    documentationUrl: "https://docs.example",
    sourceRepoUrl: "https://source.example",
    privacyPolicyUrl: "https://privacy.example",
    capabilityManifest: {
      riskBoundary: "low-risk-text-only",
      actions: [
        { name: "next_step_advice", riskLevel: "low", endpoint: "POST /delivery-advisor/next" },
        { name: "policy", riskLevel: "low", method: "GET", path: "/delivery-advisor/policy" },
        { riskLevel: "low" },
      ],
      inputPolicy: { forbidden: ["token", "full_address"] },
      outputPolicy: { forbidden: ["payment_link"] },
    },
    connectionDescriptor: {
      version: "openclaw-connect/1",
      endpoints: [
        { protocol: "custom-http", transport: "https", url: "https://provider.example" },
        { protocol: "openapi", transport: "https", url: "https://provider.example/openapi.json" },
      ],
      capabilities: {
        skills: ["tencent_delivery"],
        protocols: ["custom-http", "openapi"],
      },
    },
  };
}

describe("Hub agent and provider catalog views", () => {
  it("maps Hub agents to MAI discovery views", () => {
    const view = toMaiAgentView(providerFixture());
    assert.equal(view.id, "hub:10");
    assert.equal(view.displayName, "Tencent Delivery Advisor");
    assert.equal(view.kind, "business");
    assert.equal(view.trust.official, true);
    assert.equal(view.trust.verified, true);
    assert.deepEqual(view.protocols, ["custom-http", "openapi"]);
    assert.equal(view.riskBoundary, "low-risk-text-only");
    assert.equal(view.endpointCount, 2);
  });

  it("extracts provider actions and policies without executing actions", () => {
    const provider = toProviderView(providerFixture());
    assert.ok(provider);
    assert.equal(provider.kind, "business");
    assert.deepEqual(provider.provider.actions, [
      { name: "next_step_advice", riskLevel: "low", method: "POST", path: "/delivery-advisor/next" },
      { name: "policy", riskLevel: "low", method: "GET", path: "/delivery-advisor/policy" },
    ]);
    assert.deepEqual(provider.provider.inputPolicy, { forbidden: ["token", "full_address"] });
    assert.deepEqual(provider.provider.outputPolicy, { forbidden: ["payment_link"] });
  });

  it("filters only official and verified providers", () => {
    const provider = providerFixture();
    const unofficial: HubAgentDto = { ...provider, id: 11, official: false, verified: true };
    const unverified: HubAgentDto = { ...provider, id: 12, official: true, verified: false };
    const providers = listProviderViews([provider, unofficial, unverified]);
    assert.equal(providers.length, 1);
    assert.equal(providers[0].id, "hub:10");
  });

  it("ignores malformed provider actions", () => {
    assert.deepEqual(extractProviderActions({ actions: [{}, "bad", { name: "ok" }] }), [
      { name: "ok", riskLevel: undefined, method: undefined, path: undefined },
    ]);
  });
});
