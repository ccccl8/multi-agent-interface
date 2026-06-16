import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { verify } from "node:crypto";
import { AuditStore } from "../src/core/audit.js";
import { HubIdentityStore, publicHubIdentity } from "../src/identity/keyring.js";

describe("Hub identity keyring", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function tempRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "mai-keyring-"));
    roots.push(root);
    return root;
  }

  it("creates and reloads a stable Hub identity", async () => {
    const root = await tempRoot();
    const store = new HubIdentityStore(root);
    const first = await store.loadOrCreate();
    const second = await new HubIdentityStore(root).loadOrCreate();

    assert.equal(first.clientId, second.clientId);
    assert.equal(first.signing.publicKey, second.signing.publicKey);
    assert.equal(first.encryption.publicKey, second.encryption.publicKey);
    assert.match(first.clientId, /^mai_/);
  });

  it("exports only public identity fields for tool responses", async () => {
    const root = await tempRoot();
    const identity = await new HubIdentityStore(root).loadOrCreate();
    const response = publicHubIdentity(identity) as unknown as Record<string, unknown>;

    assert.equal(response.clientId, identity.clientId);
    assert.equal(response.signingPublicKey, identity.signing.publicKey);
    assert.equal(response.encryptionPublicKey, identity.encryption.publicKey);
    assert.equal("privateKey" in response, false);
    assert.equal(JSON.stringify(response).includes("PRIVATE KEY"), false);
  });

  it("signs Hub challenges with the local signing key", async () => {
    const root = await tempRoot();
    const store = new HubIdentityStore(root);
    const identity = await store.loadOrCreate();
    const challenge = "challenge-123";
    const signature = await store.signChallenge(challenge);

    const ok = verify(null, Buffer.from(challenge, "utf8"), identity.signing.publicKey, Buffer.from(signature, "base64url"));
    assert.equal(ok, true);
  });

  it("redacts private keys and tokens from audit details", async () => {
    const root = await tempRoot();
    const audit = new AuditStore(root);
    const event = await audit.append({
      type: "identity.test",
      summary: "redaction test",
      details: {
        privateKey: "secret-private",
        bearerToken: "secret-token",
        authorization: "Bearer secret",
        nested: { cookie: "secret-cookie" },
      },
    });

    assert.deepEqual(event.details, {
      privateKey: "[redacted]",
      bearerToken: "[redacted]",
      authorization: "[redacted]",
      nested: { cookie: "[redacted]" },
    });
  });
});
