import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import {
  RemoteSessionStore,
  connectionFromRemoteSession,
  remoteSessionFromHubConnectionSession,
  remoteSessionFromMatch,
} from "../src/connection/remote-session-store.js";
import type { HubConnectionSessionDto, HubMatchResultDto } from "../src/hub/types.js";

describe("remote session store", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "mai-remote-session-"));
    roots.push(root);
    return root;
  }

  it("maps generic Hub match results to remote session candidates", async () => {
    const match: HubMatchResultDto = {
      id: 61,
      status: "matched",
      requester: null,
      provider: {
        id: 9,
        name: "Remote Provider",
        clientId: "provider-9",
        skills: ["review"],
        connectionDescriptor: {
          version: "openclaw-connect/1",
          clientId: "provider-9",
          publicKeys: {
            encryption: { publicKey: "remote-enc" },
            signing: { publicKey: "remote-sign" },
          },
          displayName: "Remote Provider",
          endpoints: [{ protocol: "remote-mai-bridge", transport: "https", url: "https://remote.example/mai" }],
          capabilities: { protocols: ["remote-mai-bridge"], skills: ["review"] },
        },
      },
    };

    const session = remoteSessionFromMatch({ hubUrl: "https://hub.example", match, localAgentId: "local-1" });
    assert.equal(session.source, "hub-match");
    assert.equal(session.hub.matchId, 61);
    assert.equal(session.remote.agentId, "9");
    assert.equal(session.selectedProtocol, "remote-mai-bridge");
    assert.equal(session.mode, "remote-mai-bridge");
    assert.equal(session.status, "ready");
    assert.deepEqual(session.remote.descriptor.publicKeys, { encryption: "remote-enc", signing: "remote-sign" });
    assert.deepEqual(session.remote.descriptor.endpoints, [
      { protocol: "remote-mai-bridge", transport: "https", url: "https://remote.example/mai" },
    ]);

    const root = await tempRoot();
    const store = new RemoteSessionStore(root);
    await store.put(session);
    const saved = await store.get(session.id);
    assert.equal(saved?.id, session.id);
    assert.equal(saved?.hub.matchId, 61);
    assert.equal(saved?.remote.clientId, "provider-9");
  });

  it("maps accepted Hub sessions without storing bearer tokens", () => {
    const hubSession: HubConnectionSessionDto = {
      id: 71,
      requestId: 31,
      offerId: 41,
      requesterAgentId: 1,
      requesterClientId: "local-client",
      responderAgentId: 2,
      responderClientId: "remote-client",
      responderConnectionDescriptor: {
        version: "openclaw-connect/1",
        clientId: "remote-client",
        publicKeys: {
          encryption: { publicKey: "a2a-enc" },
        },
        endpoints: [{ protocol: "a2a", transport: "https", url: "https://remote.example/a2a" }],
        capabilities: { protocols: ["a2a"], skills: ["chat"] },
      },
      status: "accepted",
    };

    const session = remoteSessionFromHubConnectionSession({
      hubUrl: "https://hub.example",
      session: hubSession,
      localAgentId: "local-1",
      localClientId: "local-client",
    });

    assert.equal(session.source, "hub-public-request");
    assert.equal(session.hub.sessionId, 71);
    assert.equal(session.hub.requestId, 31);
    assert.equal(session.hub.offerId, 41);
    assert.equal(session.selectedProtocol, "a2a");
    assert.equal(session.mode, "a2a-session");
    assert.equal(session.status, "pending");
    assert.deepEqual(session.remote.descriptor.publicKeys, { encryption: "a2a-enc", signing: undefined });
    assert.equal(JSON.stringify(session).includes("token"), false);
  });

  it("creates MAI connection records from remote sessions without sending remote messages", () => {
    const session = remoteSessionFromMatch({
      match: {
        id: 81,
        status: "matched",
        requester: null,
        provider: {
          id: 5,
          name: "Manual Endpoint",
          skills: ["manual"],
          connectionDescriptor: {
            version: "openclaw-connect/1",
            endpoints: [],
            capabilities: { protocols: [], skills: ["manual"] },
          },
        },
      },
    });

    const connection = connectionFromRemoteSession({ localAgentId: "local-1", remoteSession: session });
    assert.equal(connection.localAgentId, "local-1");
    assert.equal(connection.peerAgentId, "hub:5");
    assert.equal(connection.status, "pending");
    assert.equal(connection.protocol, "manual");
    assert.equal(connection.metadata?.remoteSessionId, session.id);
  });
});
