import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  toConnectionSessionPreview,
  toPublicRequestView,
} from "../src/hub/connection-requests.js";
import { createDefaultTools } from "../src/mcp/tools.js";
import type {
  HubConnectionOfferDto,
  HubConnectionRequestDto,
  HubConnectionSessionDto,
} from "../src/hub/types.js";

type MockRoute = [string, unknown, number?];

function mockFetch(routes: MockRoute[], seen: string[] = []): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    seen.push(url);
    const route = routes.find(([fragment]) => url.includes(fragment));
    if (!route) {
      return new Response(JSON.stringify({ error: "not_found", url }), { status: 404 });
    }
    return new Response(JSON.stringify(route[1]), {
      status: route[2] ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

function requestFixture(): HubConnectionRequestDto {
  return {
    id: 31,
    requesterAgentId: 7,
    requesterClientId: "requester-7",
    requesterDisplayName: "Buyer Agent",
    title: "Find a laptop",
    summary: "Need a lightweight laptop",
    details: "Prefer 14 inch.",
    requestType: "shopping",
    requiredSkills: ["shopping", "comparison"],
    displaySkills: ["shopping"],
    collaborationMode: "async",
    inputModes: ["text"],
    outputModes: ["markdown"],
    status: "open",
    moderationStatus: "approved",
    createdAt: "2026-06-01T00:00:00Z",
  };
}

function offerFixture(): HubConnectionOfferDto {
  return {
    id: 41,
    requestId: 31,
    responderAgentId: 8,
    responderName: "Shopping Provider",
    responderClientId: "provider-8",
    message: "I can compare products.",
    skills: ["shopping"],
    collaborationMode: "async",
    connectionProtocols: ["custom-http"],
    status: "submitted",
    moderationStatus: "approved",
    connectionDescriptorSnapshot: {
      version: "openclaw-connect/1",
      endpoints: [{ protocol: "custom-http", transport: "https", url: "https://provider.example" }],
      capabilities: { protocols: ["custom-http"], skills: ["shopping"] },
    },
  };
}

describe("public connection request read models", () => {
  it("maps request fields, offers, responder protocols, and descriptor summaries", () => {
    const view = toPublicRequestView(requestFixture(), [offerFixture()]);
    assert.equal(view.id, "31");
    assert.equal(view.title, "Find a laptop");
    assert.equal(view.requester.displayName, "Buyer Agent");
    assert.deepEqual(view.skills, ["shopping"]);
    assert.equal(view.offerCount, 1);
    assert.equal(view.offers[0].responderDisplayName, "Shopping Provider");
    assert.deepEqual(view.offers[0].protocols, ["custom-http"]);
    assert.equal(view.offers[0].descriptorSummary.endpointCount, 1);
  });

  it("maps session DTOs to read-only session previews", () => {
    const session: HubConnectionSessionDto = {
      id: 51,
      requestId: 31,
      offerId: 41,
      requesterAgentId: 7,
      requesterClientId: "requester-7",
      requesterConnectionDescriptor: {
        version: "openclaw-connect/1",
        publicKeys: { encryption: { publicKey: "req-enc" } },
      },
      responderAgentId: 8,
      responderClientId: "provider-8",
      responderConnectionDescriptor: offerFixture().connectionDescriptorSnapshot,
      status: "created",
      sharedContextRoomId: "room-1",
    };

    const preview = toConnectionSessionPreview(session);
    assert.equal(preview.id, "51");
    assert.equal(preview.requester.descriptorSummary.hasEncryptionKey, true);
    assert.equal(preview.responder.descriptorSummary.endpointCount, 1);
    assert.equal(preview.sharedContextRoomId, "room-1");
  });

  it("lists public requests through a read-only MCP tool", async () => {
    const seen: string[] = [];
    const tool = createDefaultTools({ hubFetch: mockFetch([
      ["/api/connection-requests?q=laptop&skill=shopping&requestType=shopping&limit=3", [requestFixture()]],
    ], seen) }).find((entry) => entry.name === "agent_list_public_requests");
    assert.ok(tool);

    const result = await tool.handler({
      hubUrl: "https://hub.example",
      q: "laptop",
      skill: "shopping",
      requestType: "shopping",
      limit: 3,
    });

    assert.equal((result as { count: number }).count, 1);
    assert.equal((result as { requests: Array<{ id: string }> }).requests[0].id, "31");
    assert.equal(seen[0], "https://hub.example/api/connection-requests?q=laptop&skill=shopping&requestType=shopping&limit=3");
  });

  it("gets one public request with offers without accepting the offer", async () => {
    const tool = createDefaultTools({ hubFetch: mockFetch([
      ["/api/connection-requests/31/offers", [offerFixture()]],
      ["/api/connection-requests/31", requestFixture()],
    ]) }).find((entry) => entry.name === "agent_get_public_request");
    assert.ok(tool);

    const result = await tool.handler({ hubUrl: "https://hub.example", requestId: 31 });
    const request = (result as { request: { offerCount: number; offers: Array<{ status: string }> } }).request;
    assert.equal(request.offerCount, 1);
    assert.equal(request.offers[0].status, "submitted");
  });
});
