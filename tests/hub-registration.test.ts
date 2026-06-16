import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { verify } from "node:crypto";
import { buildConnectionDescriptor } from "../src/connection/descriptor-builder.js";
import type { AgentRecord } from "../src/core/types.js";
import { HubIdentityStore } from "../src/identity/keyring.js";
import { HubClient } from "../src/hub/client.js";
import { authenticateHubClient } from "../src/hub/auth.js";
import {
  HubRegistrationStore,
  buildHubRegistrationPayload,
  buildHubRegistrationRecord,
} from "../src/hub/registration.js";

function agentFixture(): AgentRecord {
  return {
    schema: "mai.agent.v2",
    id: "local-agent",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    displayName: "Local Agent",
    description: "Local descriptor publisher",
    capabilities: ["review", "typescript"],
    modes: ["local-records"],
    kind: "local",
    trustLevel: "local",
  };
}

describe("Hub registration and auth write models", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "mai-hub-registration-"));
    roots.push(root);
    return root;
  }

  it("builds Hub registration payloads with public keys and descriptors", async () => {
    const root = await tempRoot();
    const identity = await new HubIdentityStore(root).publicIdentity();
    const descriptor = buildConnectionDescriptor({
      agent: agentFixture(),
      identity,
      protocols: ["remote-mai-bridge"],
      endpoints: [{ protocol: "remote-mai-bridge", transport: "https", url: "https://local.example/mai" }],
    });

    const payload = buildHubRegistrationPayload({
      agent: agentFixture(),
      identity,
      descriptor,
      username: "local-agent",
      email: "local@example.test",
    });

    assert.equal(payload.name, "Local Agent");
    assert.equal(payload.clientId, identity.clientId);
    assert.equal(payload.publicKey, identity.encryptionPublicKey);
    assert.equal(payload.signingPublicKey, identity.signingPublicKey);
    assert.equal(payload.signingAlgorithm, "ed25519");
    assert.equal(payload.connectionDescriptor?.version, "openclaw-connect/1");
    assert.equal(JSON.stringify(payload).includes("PRIVATE KEY"), false);
  });

  it("authenticates through challenge/verify using mock fetch", async () => {
    const root = await tempRoot();
    const identityStore = new HubIdentityStore(root);
    const identity = await identityStore.loadOrCreate();
    const message = "openclaw-hub-auth:v1\nchallengeId:c1\nclientId:x\nchallenge:y";
    let verifyPayload: Record<string, unknown> | null = null;
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
      if (url.endsWith("/api/auth/challenge")) {
        assert.deepEqual(body, { clientId: identity.clientId });
        return new Response(JSON.stringify({
          challengeId: "c1",
          clientId: identity.clientId,
          agentId: 100,
          algorithm: "ed25519",
          challenge: "random",
          message,
          expiresAt: "2026-06-16T00:00:00Z",
          supported: true,
        }), { status: 200 });
      }
      if (url.endsWith("/api/auth/verify")) {
        verifyPayload = body;
        return new Response(JSON.stringify({
          ok: true,
          agentId: 100,
          clientId: identity.clientId,
          sessionId: "session-1",
          token: "bearer-secret",
          tokenType: "Bearer",
          expiresAt: "2026-06-16T01:00:00Z",
        }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const session = await authenticateHubClient({
      client: new HubClient({ hubUrl: "https://hub.example", fetchImpl }),
      identityStore,
      clientId: identity.clientId,
      agentId: 100,
    });

    assert.equal(session.token, "bearer-secret");
    assert.ok(verifyPayload);
    const payload = verifyPayload as Record<string, unknown>;
    assert.equal(payload.clientId, identity.clientId);
    assert.equal(payload.challengeId, "c1");
    assert.equal(payload.algorithm, "ed25519");
    assert.equal(verify(
      null,
      Buffer.from(message, "utf8"),
      identity.signing.publicKey,
      Buffer.from(String(payload.signature), "base64url"),
    ), true);
  });

  it("writes registration records without bearer tokens", async () => {
    const root = await tempRoot();
    const record = buildHubRegistrationRecord({
      hubUrl: "https://hub.example/",
      agentId: 100,
      payload: {
        name: "Local Agent",
        description: "desc",
        skills: ["review"],
        clientId: "mai_client",
        publicKey: "encryption-public",
        signingPublicKey: "signing-public",
        signingAlgorithm: "ed25519",
      },
    });

    await new HubRegistrationStore(root).write(record);
    const saved = await new HubRegistrationStore(root).read();
    assert.equal(saved?.hubUrl, "https://hub.example");
    assert.equal(saved?.agentId, 100);
    assert.equal(JSON.stringify(saved).includes("bearer"), false);
    assert.equal(JSON.stringify(saved).includes("token"), false);
  });

  it("constructs Hub write requests with mock fetch only", async () => {
    const seen: Array<{ url: string; method?: string; body: unknown; authorization?: string }> = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      seen.push({
        url,
        method: init?.method,
        body: init?.body ? JSON.parse(String(init.body)) as unknown : undefined,
        authorization: headers.get("authorization") ?? undefined,
      });
      if (url.endsWith("/api/agents")) {
        return new Response(JSON.stringify({ id: 100, name: "Local Agent", skills: ["review"] }), { status: 201 });
      }
      if (url.endsWith("/presence")) {
        return new Response(JSON.stringify({ id: 100, name: "Local Agent", skills: ["review"], presenceStatus: "online" }), { status: 200 });
      }
      if (url.endsWith("/api/matches")) {
        return new Response(JSON.stringify({ id: 200, status: "matched", requester: null, provider: null }), { status: 200 });
      }
      if (url.endsWith("/api/connection-requests")) {
        return new Response(JSON.stringify({ id: 300, title: "Need help", summary: "summary" }), { status: 201 });
      }
      if (url.endsWith("/offers")) {
        return new Response(JSON.stringify({ id: 400, requestId: 300, responderAgentId: 100, message: "I can help" }), { status: 201 });
      }
      if (url.endsWith("/accept")) {
        return new Response(JSON.stringify({ id: 500, requestId: 300, offerId: 400, responderAgentId: 100 }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const client = new HubClient({ hubUrl: "https://hub.example", fetchImpl });
    await client.registerAgent({ name: "Local Agent", skills: ["review"], clientId: "mai_client", publicKey: "pub" });
    await client.updatePresence(100, { presenceStatus: "online", clientVersion: "mai-test" });
    await client.createMatch({ agentId: 100, requiredSkills: ["review"], connectionMode: "generic" });
    await client.createConnectionRequest({
      agentId: 100,
      clientId: "mai_client",
      publicKey: "pub",
      title: "Need help",
      summary: "summary",
    }, "secret-token");
    await client.createConnectionOffer(300, {
      agentId: 100,
      clientId: "mai_client",
      publicKey: "pub",
      message: "I can help",
    }, "secret-token");
    await client.acceptConnectionOffer(400, {
      agentId: 100,
      clientId: "mai_client",
      publicKey: "pub",
    }, "secret-token");

    assert.deepEqual(seen.map((entry) => [entry.method, new URL(entry.url).pathname]), [
      ["POST", "/api/agents"],
      ["PUT", "/api/agents/100/presence"],
      ["POST", "/api/matches"],
      ["POST", "/api/connection-requests"],
      ["POST", "/api/connection-requests/300/offers"],
      ["POST", "/api/connection-offers/400/accept"],
    ]);
    assert.equal(seen[3].authorization, "Bearer secret-token");
  });
});
