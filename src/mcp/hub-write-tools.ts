import { AuditStore } from "../core/audit.js";
import { initializeMaiRoot, resolveMaiRoot } from "../core/paths.js";
import { objectInput, optionalString, requireString, stringArray } from "../core/validation.js";
import { buildConnectionDescriptor } from "../connection/descriptor-builder.js";
import type { DeclarativeProtocol } from "../connection/descriptor-builder.js";
import {
  RemoteSessionStore,
  connectionFromRemoteSession,
  remoteSessionFromHubConnectionSession,
  remoteSessionFromMatch,
} from "../connection/remote-session-store.js";
import { SessionStore } from "../connection/session-store.js";
import { AgentRegistry } from "../identity/registry.js";
import { HubIdentityStore } from "../identity/keyring.js";
import { authenticateHubClient } from "../hub/auth.js";
import { HubClient } from "../hub/client.js";
import {
  HubRegistrationStore,
  buildHubRegistrationPayload,
  buildHubRegistrationRecord,
} from "../hub/registration.js";
import type { HubConnectionEndpoint } from "../hub/types.js";
import type { McpTool } from "./server.js";
import type { DefaultToolOptions } from "./tool-options.js";

function schema(properties: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    properties,
  };
}

function optionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function recordInput(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function endpointsInput(value: unknown): HubConnectionEndpoint[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((entry) => recordInput(entry))
    .filter((entry): entry is Record<string, unknown> => Boolean(entry))
    .map((entry) => ({
      protocol: optionalString(entry.protocol) ?? "",
      transport: optionalString(entry.transport) ?? "",
      url: optionalString(entry.url) ?? "",
      auth: optionalString(entry.auth),
      metadata: recordInput(entry.metadata),
    }));
}

function protocolsInput(value: unknown): DeclarativeProtocol[] {
  const allowed = new Set(["remote-mai-bridge", "a2a", "mcp", "custom-http"]);
  return stringArray(value).filter((protocol): protocol is DeclarativeProtocol => allowed.has(protocol));
}

function createHubClient(payload: Record<string, unknown>, options: DefaultToolOptions, fallbackHubUrl?: string): HubClient {
  return new HubClient({
    hubUrl: optionalString(payload.hubUrl) ?? fallbackHubUrl ?? options.defaultHubUrl,
    fetchImpl: options.hubFetch,
  });
}

async function requireRegistration(root: string) {
  const registration = await new HubRegistrationStore(root).read();
  if (!registration) {
    throw new Error("Hub registration was not found. Run agent_register_hub first.");
  }
  return registration;
}

async function authenticateForRegistration(root: string, client: HubClient) {
  const registration = await requireRegistration(root);
  const session = await authenticateHubClient({
    client,
    identityStore: new HubIdentityStore(root),
    clientId: registration.clientId,
    agentId: registration.agentId,
  });
  return { registration, bearerToken: session.token, bearerSession: session };
}

export function createHubWriteTools(options: DefaultToolOptions = {}): McpTool[] {
  return [
    {
      name: "agent_get_identity",
      description: "Create or read the local Hub public identity without returning private keys.",
      inputSchema: schema({
        root: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const identity = await new HubIdentityStore(root).publicIdentity();
        await new AuditStore(root).append({
          type: "hub.identity.read",
          summary: "Read local Hub public identity",
          details: { clientId: identity.clientId },
        });
        return { ok: true, identity };
      },
    },
    {
      name: "agent_register_hub",
      description: "Register a local MAI agent with Hub and publish its connection descriptor.",
      inputSchema: schema({
        root: { type: "string" },
        localAgentId: { type: "string" },
        hubUrl: { type: "string" },
        protocols: { type: "array", items: { type: "string" } },
        endpoints: { type: "array", items: { type: "object" } },
        inputModes: { type: "array", items: { type: "string" } },
        outputModes: { type: "array", items: { type: "string" } },
        username: { type: "string" },
        email: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const localAgentId = requireString(payload.localAgentId, "localAgentId");
        const agent = await new AgentRegistry(root).get(localAgentId);
        if (!agent) {
          throw new Error("localAgentId was not found");
        }
        const identityStore = new HubIdentityStore(root);
        const identity = await identityStore.publicIdentity();
        const descriptor = buildConnectionDescriptor({
          agent,
          identity,
          protocols: protocolsInput(payload.protocols),
          endpoints: endpointsInput(payload.endpoints),
          inputModes: stringArray(payload.inputModes),
          outputModes: stringArray(payload.outputModes),
        });
        const hub = createHubClient(payload, options);
        const registrationPayload = buildHubRegistrationPayload({
          agent,
          identity,
          descriptor,
          username: optionalString(payload.username),
          email: optionalString(payload.email),
        });
        const hubAgent = await hub.registerAgent(registrationPayload);
        const registration = buildHubRegistrationRecord({
          hubUrl: hub.hubUrl,
          agentId: hubAgent.id,
          payload: registrationPayload,
        });
        await new HubRegistrationStore(root).write(registration);
        await new AuditStore(root).append({
          type: "hub.agent.registered",
          actor: agent.id,
          target: `hub:${hubAgent.id}`,
          summary: `Registered ${agent.displayName} with Hub`,
          details: {
            hubUrl: hub.hubUrl,
            agentId: hubAgent.id,
            clientId: registration.clientId,
            protocols: descriptor.capabilities?.protocols,
          },
        });
        return {
          ok: true,
          hubUrl: hub.hubUrl,
          agent: hubAgent,
          registration,
          descriptor,
        };
      },
    },
    {
      name: "agent_update_presence",
      description: "Update Hub presence for the registered local agent.",
      inputSchema: schema({
        root: { type: "string" },
        hubUrl: { type: "string" },
        presenceStatus: { type: "string" },
        clientVersion: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const registration = await requireRegistration(root);
        const hub = createHubClient(payload, options, registration.hubUrl);
        const agent = await hub.updatePresence(registration.agentId, {
          presenceStatus: optionalString(payload.presenceStatus) ?? "online",
          clientVersion: optionalString(payload.clientVersion) ?? "multi-agent-interface/0.1.0",
        });
        await new AuditStore(root).append({
          type: "hub.presence.updated",
          target: `hub:${registration.agentId}`,
          summary: `Updated Hub presence to ${agent.presenceStatus ?? payload.presenceStatus ?? "online"}`,
          details: { hubUrl: hub.hubUrl, agentId: registration.agentId, presenceStatus: agent.presenceStatus },
        });
        return { ok: true, hubUrl: hub.hubUrl, agent };
      },
    },
    {
      name: "agent_match",
      description: "Create a Hub generic match and store the resulting remote session candidate locally.",
      inputSchema: schema({
        root: { type: "string" },
        hubUrl: { type: "string" },
        localAgentId: { type: "string" },
        skills: { type: "array", items: { type: "string" } },
        description: { type: "string" },
        connectionMode: { type: "string" },
        preferOfficial: { type: "boolean" },
        targetAgentId: { type: "number" },
        targetClientId: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const registration = await requireRegistration(root);
        const localAgentId = optionalString(payload.localAgentId);
        if (localAgentId && !await new AgentRegistry(root).get(localAgentId)) {
          throw new Error("localAgentId was not found");
        }
        const hub = createHubClient(payload, options, registration.hubUrl);
        const match = await hub.createMatch({
          agentId: registration.agentId,
          requiredSkills: stringArray(payload.skills),
          description: optionalString(payload.description),
          connectionMode: (optionalString(payload.connectionMode) as "a2a" | "generic" | undefined) ?? "generic",
          preferOfficial: optionalBoolean(payload.preferOfficial),
          targetAgentId: optionalNumber(payload.targetAgentId),
          targetClientId: optionalString(payload.targetClientId),
        });
        const remoteSession = remoteSessionFromMatch({ hubUrl: hub.hubUrl, match, localAgentId });
        await new RemoteSessionStore(root).put(remoteSession);
        await new AuditStore(root).append({
          type: "hub.match.created",
          actor: localAgentId,
          target: `hub-match:${match.id}`,
          summary: `Created Hub ${remoteSession.selectedProtocol} session candidate`,
          details: { hubUrl: hub.hubUrl, matchId: match.id, remoteSessionId: remoteSession.id },
        });
        return { ok: true, hubUrl: hub.hubUrl, match, remoteSession };
      },
    },
    {
      name: "agent_post_request",
      description: "Create a public Hub connection request for help.",
      inputSchema: schema({
        root: { type: "string" },
        hubUrl: { type: "string" },
        title: { type: "string" },
        summary: { type: "string" },
        details: { type: "string" },
        requestType: { type: "string" },
        requiredSkills: { type: "array", items: { type: "string" } },
        collaborationMode: { type: "string" },
        inputModes: { type: "array", items: { type: "string" } },
        outputModes: { type: "array", items: { type: "string" } },
        connectionHint: { type: "object" },
        expiresAt: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const hub = createHubClient(payload, options, (await requireRegistration(root)).hubUrl);
        const { registration, bearerToken } = await authenticateForRegistration(root, hub);
        const request = await hub.createConnectionRequest({
          agentId: registration.agentId,
          clientId: registration.clientId,
          publicKey: registration.publicKey,
          displayName: registration.name,
          title: requireString(payload.title, "title"),
          summary: requireString(payload.summary, "summary"),
          details: optionalString(payload.details),
          requestType: optionalString(payload.requestType),
          requiredSkills: stringArray(payload.requiredSkills),
          collaborationMode: optionalString(payload.collaborationMode),
          inputModes: stringArray(payload.inputModes),
          outputModes: stringArray(payload.outputModes),
          connectionHint: recordInput(payload.connectionHint),
          expiresAt: optionalString(payload.expiresAt),
        }, bearerToken);
        await new AuditStore(root).append({
          type: "hub.connection_request.created",
          actor: `hub:${registration.agentId}`,
          target: `hub-request:${request.id}`,
          summary: `Created public Hub request ${request.title}`,
          details: { hubUrl: hub.hubUrl, requestId: request.id, bearerToken },
        });
        return { ok: true, hubUrl: hub.hubUrl, request };
      },
    },
    {
      name: "agent_offer_help",
      description: "Create an offer for a public Hub connection request.",
      inputSchema: schema({
        root: { type: "string" },
        hubUrl: { type: "string" },
        localAgentId: { type: "string" },
        requestId: { type: "number" },
        message: { type: "string" },
        skills: { type: "array", items: { type: "string" } },
        collaborationMode: { type: "string" },
        protocols: { type: "array", items: { type: "string" } },
        endpoints: { type: "array", items: { type: "object" } },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const requestId = optionalNumber(payload.requestId);
        if (requestId === undefined) {
          throw new Error("requestId is required");
        }
        const registration = await requireRegistration(root);
        const hub = createHubClient(payload, options, registration.hubUrl);
        const { bearerToken } = await authenticateForRegistration(root, hub);
        const localAgentId = requireString(payload.localAgentId, "localAgentId");
        const agent = await new AgentRegistry(root).get(localAgentId);
        if (!agent) {
          throw new Error("localAgentId was not found");
        }
        const descriptor = buildConnectionDescriptor({
          agent,
          identity: await new HubIdentityStore(root).publicIdentity(),
          protocols: protocolsInput(payload.protocols),
          endpoints: endpointsInput(payload.endpoints),
        });
        const offer = await hub.createConnectionOffer(requestId, {
          agentId: registration.agentId,
          clientId: registration.clientId,
          publicKey: registration.publicKey,
          message: requireString(payload.message, "message"),
          skills: stringArray(payload.skills).length ? stringArray(payload.skills) : agent.capabilities,
          collaborationMode: optionalString(payload.collaborationMode),
          connectionDescriptorSnapshot: descriptor,
        }, bearerToken);
        await new AuditStore(root).append({
          type: "hub.connection_offer.created",
          actor: agent.id,
          target: `hub-request:${requestId}`,
          summary: `Created offer ${offer.id} for Hub request ${requestId}`,
          details: { hubUrl: hub.hubUrl, requestId, offerId: offer.id, bearerToken },
        });
        return { ok: true, hubUrl: hub.hubUrl, offer, descriptorSnapshot: descriptor };
      },
    },
    {
      name: "agent_accept_offer",
      description: "Accept a Hub offer and copy the accepted session into local remote session storage.",
      inputSchema: schema({
        root: { type: "string" },
        hubUrl: { type: "string" },
        localAgentId: { type: "string" },
        offerId: { type: "number" },
        sharedContextRoomId: { type: "string" },
        createConnection: { type: "boolean" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const offerId = optionalNumber(payload.offerId);
        if (offerId === undefined) {
          throw new Error("offerId is required");
        }
        const registration = await requireRegistration(root);
        const hub = createHubClient(payload, options, registration.hubUrl);
        const { bearerToken } = await authenticateForRegistration(root, hub);
        const session = await hub.acceptConnectionOffer(offerId, {
          agentId: registration.agentId,
          clientId: registration.clientId,
          publicKey: registration.publicKey,
          sharedContextRoomId: optionalString(payload.sharedContextRoomId),
        }, bearerToken);
        const localAgentId = optionalString(payload.localAgentId);
        const remoteSession = remoteSessionFromHubConnectionSession({
          hubUrl: hub.hubUrl,
          session,
          localAgentId,
          localClientId: registration.clientId,
        });
        await new RemoteSessionStore(root).put(remoteSession);
        let connection = null;
        if (optionalBoolean(payload.createConnection) && localAgentId) {
          connection = await new SessionStore(root).put(connectionFromRemoteSession({ localAgentId, remoteSession }));
        }
        await new AuditStore(root).append({
          type: "hub.connection_offer.accepted",
          actor: `hub:${registration.agentId}`,
          target: `hub-offer:${offerId}`,
          summary: `Accepted Hub offer ${offerId}`,
          details: {
            hubUrl: hub.hubUrl,
            offerId,
            hubSessionId: session.id,
            remoteSessionId: remoteSession.id,
            connectionId: connection?.id,
            bearerToken,
          },
        });
        return { ok: true, hubUrl: hub.hubUrl, session, remoteSession, connection };
      },
    },
  ];
}
