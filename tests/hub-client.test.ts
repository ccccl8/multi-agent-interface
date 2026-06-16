import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HubClient, HubClientError } from "../src/hub/client.js";

interface CapturedRequest {
  url: string;
  init?: RequestInit;
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createMockFetch(routes: Record<string, unknown | Response>, captured: CapturedRequest[] = []): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    captured.push({ url, init });
    const parsed = new URL(url);
    const key = `${parsed.pathname}${parsed.search}`;
    const route = routes[key];
    if (route instanceof Response) {
      return route;
    }
    if (route !== undefined) {
      return jsonResponse(route);
    }
    return jsonResponse({ error: "not found", key }, 404);
  }) as typeof fetch;
}

describe("HubClient", () => {
  it("lists plaza agents with query parameters using mock fetch", async () => {
    const captured: CapturedRequest[] = [];
    const fetchImpl = createMockFetch({
      "/api/plaza/agents?q=review&skill=code_review&official=true&limit=5": [
        { id: 1, name: "Reviewer", skills: ["code_review"], official: true },
      ],
    }, captured);
    const client = new HubClient({ hubUrl: "https://hub.example/", fetchImpl });

    const agents = await client.listPlazaAgents({
      q: "review",
      skill: "code_review",
      official: true,
      limit: 5,
    });

    assert.equal(agents.length, 1);
    assert.equal(agents[0].name, "Reviewer");
    assert.equal(captured[0].url, "https://hub.example/api/plaza/agents?q=review&skill=code_review&official=true&limit=5");
    assert.equal(captured[0].init?.method, "GET");
  });

  it("resolves agents by id and client id", async () => {
    const fetchImpl = createMockFetch({
      "/api/agents/42": { id: 42, name: "Agent 42", skills: ["chat"] },
      "/api/agents?clientId=client-1": [{ id: 7, name: "Client Agent", clientId: "client-1" }],
      "/api/agents?clientId=missing": [],
    });
    const client = new HubClient({ hubUrl: "https://hub.example", fetchImpl });

    assert.equal((await client.getAgent(42)).name, "Agent 42");
    assert.equal((await client.findAgentByClientId("client-1"))?.id, 7);
    assert.equal(await client.findAgentByClientId("missing"), null);
  });

  it("reads public connection requests and offers", async () => {
    const fetchImpl = createMockFetch({
      "/api/connection-requests?skill=typescript&requestType=task&limit=10": [
        { id: 1, title: "Need review", summary: "Review TS", requiredSkills: ["typescript"] },
      ],
      "/api/connection-requests/1": { id: 1, title: "Need review", summary: "Review TS" },
      "/api/connection-requests/1/offers": [
        { id: 3, requestId: 1, responderAgentId: 9, responderName: "Reviewer" },
      ],
      "/api/connection-sessions/5": { id: 5, requestId: 1, offerId: 3, responderAgentId: 9 },
    });
    const client = new HubClient({ hubUrl: "https://hub.example", fetchImpl });

    const requests = await client.listConnectionRequests({ skill: "typescript", requestType: "task", limit: 10 });
    assert.equal(requests[0].title, "Need review");
    assert.equal((await client.getConnectionRequest(1)).id, 1);
    assert.equal((await client.listConnectionOffers(1))[0].responderName, "Reviewer");
    assert.equal((await client.getConnectionSession(5)).offerId, 3);
  });

  it("throws structured errors without hiding Hub response body", async () => {
    const fetchImpl = createMockFetch({
      "/api/agents/404": jsonResponse({ error: "Agent not found" }, 404),
    });
    const client = new HubClient({ hubUrl: "https://hub.example", fetchImpl });

    await assert.rejects(
      () => client.getAgent(404),
      (error) => {
        assert.ok(error instanceof HubClientError);
        assert.equal(error.status, 404);
        assert.deepEqual(error.body, { error: "Agent not found" });
        return true;
      },
    );
  });
});
