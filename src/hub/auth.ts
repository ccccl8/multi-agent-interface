import { HubIdentityStore } from "../identity/keyring.js";
import { HubClient } from "./client.js";

export interface HubBearerSession {
  token: string;
  tokenType: "Bearer";
  sessionId: string;
  agentId: number;
  clientId: string;
  expiresAt: string;
}

export async function authenticateHubClient(input: {
  client: HubClient;
  identityStore: HubIdentityStore;
  clientId: string;
  agentId: number;
}): Promise<HubBearerSession> {
  const challenge = await input.client.createAuthChallenge(input.clientId);
  if (challenge.clientId !== input.clientId || challenge.agentId !== input.agentId) {
    throw new Error("Hub auth challenge does not match local registration");
  }
  if (challenge.algorithm !== "ed25519" || !challenge.supported) {
    throw new Error(`Hub auth challenge uses unsupported algorithm: ${challenge.algorithm}`);
  }

  const signature = await input.identityStore.signChallenge(challenge.message);
  const verified = await input.client.verifyAuthChallenge({
    clientId: input.clientId,
    challengeId: challenge.challengeId,
    algorithm: "ed25519",
    signature,
  });
  if (!verified.ok || verified.tokenType !== "Bearer" || !verified.token) {
    throw new Error("Hub auth verification did not return a bearer token");
  }
  if (verified.clientId !== input.clientId || verified.agentId !== input.agentId) {
    throw new Error("Hub auth verification does not match local registration");
  }
  return {
    token: verified.token,
    tokenType: "Bearer",
    sessionId: verified.sessionId,
    agentId: verified.agentId,
    clientId: verified.clientId,
    expiresAt: verified.expiresAt,
  };
}
