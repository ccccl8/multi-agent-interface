import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createDefaultTools } from "../src/mcp/tools.js";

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

function tool(name: string, fetchImpl: typeof fetch = mockFetch([])) {
  const result = createDefaultTools({ hubFetch: fetchImpl }).find((entry) => entry.name === name);
  assert.ok(result);
  return result;
}

function hubAgent(id = 21) {
  return {
    id,
    agentId: id,
    name: "Hub Agent",
    displayName: "Hub Agent",
    description: "Remote helper",
    displaySkills: ["shopping"],
    official: true,
    verified: true,
    operatorName: "OpenClaw",
    capabilityManifest: {
      actions: [{ name: "search_items", endpoint: "POST /search", riskLevel: "low" }],
      inputPolicy: { forbidden: ["password"] },
      outputPolicy: { forbidden: ["payment_link"] },
    },
    connectionDescriptor: {
      version: "openclaw-connect/1",
      publicKeys: {
        encryption: { publicKey: "enc" },
        signing: { publicKey: "sig" },
      },
      endpoints: [{ protocol: "custom-http", transport: "https", url: "https://agent.example" }],
      capabilities: { skills: ["shopping"], protocols: ["custom-http"] },
    },
  };
}

describe("Hub discovery MCP tools", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  it("searches Hub agents with mock fetch data", async () => {
    const seen: string[] = [];
    const result = await tool("agent_search_hub", mockFetch([
      ["/api/plaza/agents?q=shop&skill=shopping&limit=5", [hubAgent()]],
    ], seen)).handler({ hubUrl: "https://hub.example", q: "shop", skill: "shopping", limit: 5 });

    assert.equal((result as { ok: boolean }).ok, true);
    assert.equal((result as { count: number }).count, 1);
    assert.equal((result as { agents: Array<{ id: string; displayName: string }> }).agents[0].id, "hub:21");
    assert.equal(seen[0], "https://hub.example/api/plaza/agents?q=shop&skill=shopping&limit=5");
  });

  it("resolves Hub agents by agentId and clientId", async () => {
    const byId = await tool("agent_resolve_agent", mockFetch([
      ["/api/agents/21", hubAgent(21)],
    ])).handler({ hubUrl: "https://hub.example", agentId: 21 });
    assert.equal((byId as { agent: { id: string } }).agent.id, "hub:21");

    const byClientId = await tool("agent_resolve_agent", mockFetch([
      ["/api/agents?clientId=client-1", [hubAgent(22)]],
    ])).handler({ hubUrl: "https://hub.example", clientId: "client-1" });
    assert.equal((byClientId as { agent: { id: string } }).agent.id, "hub:22");
  });

  it("lists only official and verified providers without executing actions", async () => {
    const result = await tool("agent_list_providers", mockFetch([
      ["/api/plaza/agents?skill=shopping&official=true&verified=true", [hubAgent()]],
    ])).handler({ hubUrl: "https://hub.example", skill: "shopping" });

    const providers = (result as { providers: Array<{ provider: { actions: unknown[] } }> }).providers;
    assert.equal(providers.length, 1);
    assert.deepEqual(providers[0].provider.actions, [
      { name: "search_items", riskLevel: "low", method: "POST", path: "/search" },
    ]);
  });

  it("keeps agent_find local-only by default", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "mai-hub-find-local-"));
    roots.push(root);
    await tool("agent_init").handler({ root });
    await tool("agent_register_local").handler({
      root,
      displayName: "Local Shopper",
      capabilities: ["shopping"],
    });

    const result = await tool("agent_find", mockFetch([], [])).handler({ root, query: "shop" });
    assert.equal((result as { source: string }).source, "local");
    assert.equal((result as { count: number }).count, 1);
  });

  it("merges Hub results only when includeHub is true", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "mai-hub-find-merge-"));
    roots.push(root);
    await tool("agent_init").handler({ root });
    await tool("agent_register_local").handler({
      root,
      displayName: "Local Shopper",
      capabilities: ["shopping"],
    });

    const result = await tool("agent_find", mockFetch([
      ["/api/plaza/agents?q=shop", [hubAgent()]],
    ])).handler({ root, query: "shop", includeHub: true, hubUrl: "https://hub.example" });

    assert.equal((result as { source: string }).source, "local+hub");
    assert.equal((result as { count: number }).count, 2);
    assert.equal((result as { hubAgents: unknown[] }).hubAgents.length, 1);
  });

  it("returns local results plus a warning when Hub is unavailable", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "mai-hub-find-fallback-"));
    roots.push(root);
    await tool("agent_init").handler({ root });
    await tool("agent_register_local").handler({
      root,
      displayName: "Local Shopper",
      capabilities: ["shopping"],
    });

    const failingFetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    const result = await tool("agent_find", failingFetch).handler({
      root,
      query: "shop",
      includeHub: true,
      hubUrl: "https://hub.example",
    });

    assert.equal((result as { ok: boolean }).ok, true);
    assert.equal((result as { count: number }).count, 1);
    assert.deepEqual((result as { warnings: string[] }).warnings, ["offline"]);
  });
});
