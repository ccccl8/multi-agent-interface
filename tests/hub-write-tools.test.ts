import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { AuditStore } from "../src/core/audit.js";
import { createDefaultTools } from "../src/mcp/tools.js";

interface SeenRequest {
  url: string;
  method?: string;
  body: Record<string, unknown>;
  authorization?: string;
}

function mockHubFetch(seen: SeenRequest[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    seen.push({ url, method: init?.method, body, authorization: headers.get("authorization") ?? undefined });
    if (url.endsWith("/api/agents")) {
      return new Response(JSON.stringify({
        id: 100,
        name: body.name,
        skills: body.skills,
        clientId: body.clientId,
        connectionDescriptor: body.connectionDescriptor,
      }), { status: 201 });
    }
    if (url.endsWith("/api/agents/100/presence")) {
      return new Response(JSON.stringify({
        id: 100,
        name: "Local Agent",
        skills: ["review"],
        presenceStatus: body.presenceStatus,
      }), { status: 200 });
    }
    if (url.endsWith("/api/auth/challenge")) {
      return new Response(JSON.stringify({
        challengeId: "challenge-1",
        clientId: body.clientId,
        agentId: 100,
        algorithm: "ed25519",
        challenge: "random",
        message: "sign-this-message",
        expiresAt: "2026-06-16T00:00:00Z",
        supported: true,
      }), { status: 200 });
    }
    if (url.endsWith("/api/auth/verify")) {
      return new Response(JSON.stringify({
        ok: true,
        agentId: 100,
        clientId: body.clientId,
        sessionId: "auth-session-1",
        token: "secret-bearer-token",
        tokenType: "Bearer",
        expiresAt: "2026-06-16T01:00:00Z",
      }), { status: 200 });
    }
    if (url.endsWith("/api/matches")) {
      return new Response(JSON.stringify({
        id: 200,
        status: "matched",
        requester: null,
        provider: {
          id: 101,
          name: "Remote Agent",
          clientId: "remote-client",
          skills: ["review"],
          connectionDescriptor: {
            version: "openclaw-connect/1",
            clientId: "remote-client",
            endpoints: [{ protocol: "remote-mai-bridge", transport: "https", url: "https://remote.example/mai" }],
            capabilities: { protocols: ["remote-mai-bridge"], skills: ["review"] },
          },
        },
      }), { status: 200 });
    }
    if (url.endsWith("/api/connection-requests")) {
      return new Response(JSON.stringify({
        id: 300,
        title: body.title,
        summary: body.summary,
        requiredSkills: body.requiredSkills,
      }), { status: 201 });
    }
    if (url.endsWith("/api/connection-requests/300/offers")) {
      return new Response(JSON.stringify({
        id: 400,
        requestId: 300,
        responderAgentId: 100,
        message: body.message,
        skills: body.skills,
        connectionDescriptorSnapshot: body.connectionDescriptorSnapshot,
      }), { status: 201 });
    }
    if (url.endsWith("/api/connection-offers/400/accept")) {
      return new Response(JSON.stringify({
        id: 500,
        requestId: 300,
        offerId: 400,
        requesterAgentId: 99,
        requesterClientId: "requester-client",
        requesterConnectionDescriptor: {
          version: "openclaw-connect/1",
          clientId: "requester-client",
          endpoints: [{ protocol: "remote-mai-bridge", transport: "https", url: "https://requester.example/mai" }],
          capabilities: { protocols: ["remote-mai-bridge"], skills: ["review"] },
        },
        responderAgentId: 100,
        responderClientId: body.clientId,
        status: "accepted",
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: "not_found", url }), { status: 404 });
  }) as typeof fetch;
}

describe("Hub write MCP tools", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "mai-hub-write-tools-"));
    roots.push(root);
    return root;
  }

  function tool(name: string, seen: SeenRequest[]) {
    const found = createDefaultTools({ hubFetch: mockHubFetch(seen) }).find((entry) => entry.name === name);
    assert.ok(found);
    return found;
  }

  it("registers Hub identity, matches, creates requests/offers, and accepts sessions with mock Hub", async () => {
    const root = await tempRoot();
    const seen: SeenRequest[] = [];
    await tool("agent_init", seen).handler({ root });
    const local = await tool("agent_register_local", seen).handler({
      root,
      displayName: "Local Agent",
      description: "Can review code",
      capabilities: ["review"],
    }) as { agent: { id: string } };

    const identityResult = await tool("agent_get_identity", seen).handler({ root }) as {
      identity: { clientId: string; signingPublicKey: string; encryptionPublicKey: string };
    };
    assert.match(identityResult.identity.clientId, /^mai_/);
    assert.equal(JSON.stringify(identityResult).includes("PRIVATE KEY"), false);

    const registration = await tool("agent_register_hub", seen).handler({
      root,
      localAgentId: local.agent.id,
      hubUrl: "https://hub.example",
      protocols: ["remote-mai-bridge"],
      endpoints: [{ protocol: "remote-mai-bridge", transport: "https", url: "https://local.example/mai" }],
    }) as { registration: { agentId: number; clientId: string }; descriptor: { version: string } };
    assert.equal(registration.registration.agentId, 100);
    assert.equal(registration.descriptor.version, "openclaw-connect/1");

    const presence = await tool("agent_update_presence", seen).handler({
      root,
      presenceStatus: "online",
    }) as { agent: { presenceStatus: string } };
    assert.equal(presence.agent.presenceStatus, "online");

    const matchResult = await tool("agent_match", seen).handler({
      root,
      localAgentId: local.agent.id,
      skills: ["review"],
      connectionMode: "generic",
      targetClientId: "remote-client",
    }) as { remoteSession: { id: string; selectedProtocol: string } };
    assert.equal(matchResult.remoteSession.selectedProtocol, "remote-mai-bridge");

    const connectionResult = await tool("agent_connect", seen).handler({
      root,
      localAgentId: local.agent.id,
      remoteSessionId: matchResult.remoteSession.id,
    }) as { connection: { mode: string; status: string; metadata: { remoteSessionId: string } } };
    assert.equal(connectionResult.connection.mode, "remote-mai-bridge");
    assert.equal(connectionResult.connection.status, "active");
    assert.equal(connectionResult.connection.metadata.remoteSessionId, matchResult.remoteSession.id);

    const requestResult = await tool("agent_post_request", seen).handler({
      root,
      title: "Need review",
      summary: "Please review a small TypeScript change.",
      requiredSkills: ["review"],
      collaborationMode: "async",
    }) as { request: { id: number } };
    assert.equal(requestResult.request.id, 300);

    const offerResult = await tool("agent_offer_help", seen).handler({
      root,
      localAgentId: local.agent.id,
      requestId: 300,
      message: "I can review it.",
      skills: ["review"],
      protocols: ["remote-mai-bridge"],
      endpoints: [{ protocol: "remote-mai-bridge", transport: "https", url: "https://local.example/mai" }],
    }) as { offer: { id: number; connectionDescriptorSnapshot: { version: string } } };
    assert.equal(offerResult.offer.id, 400);
    assert.equal(offerResult.offer.connectionDescriptorSnapshot.version, "openclaw-connect/1");

    const accepted = await tool("agent_accept_offer", seen).handler({
      root,
      localAgentId: local.agent.id,
      offerId: 400,
      createConnection: true,
    }) as { remoteSession: { hub: { sessionId: number } }; connection: { protocol: string } };
    assert.equal(accepted.remoteSession.hub.sessionId, 500);
    assert.equal(accepted.connection.protocol, "remote-mai-bridge");

    assert.equal(seen.some((entry) => entry.url === "https://hub.example/api/matches" && entry.method === "POST"), true);
    assert.equal(seen.some((entry) => entry.url === "https://hub.example/api/connection-requests" && entry.authorization === "Bearer secret-bearer-token"), true);
    assert.equal(seen.some((entry) => entry.url === "https://hub.example/api/connection-requests/300/offers" && Boolean(entry.body.connectionDescriptorSnapshot)), true);

    const auditText = JSON.stringify(await new AuditStore(root).list());
    assert.equal(auditText.includes("secret-bearer-token"), false);
    assert.equal(auditText.includes("[redacted]"), true);
  });
});
