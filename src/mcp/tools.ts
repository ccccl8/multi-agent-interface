import { AuditStore } from "../core/audit.js";
import { createId, nowIso } from "../core/ids.js";
import { MemoryStore } from "../core/memory.js";
import { initializeMaiRoot, resolveMaiRoot } from "../core/paths.js";
import { objectInput, optionalString, requireString, stringArray } from "../core/validation.js";
import { ConnectionManager } from "../connection/connection-manager.js";
import { RemoteSessionStore, connectionFromRemoteSession } from "../connection/remote-session-store.js";
import { SessionStore } from "../connection/session-store.js";
import { ShareService } from "../collaboration/shares.js";
import { WorkRecordService } from "../collaboration/tasks.js";
import { getWorkContext } from "../collaboration/work-context.js";
import { AgentRegistry } from "../identity/registry.js";
import { toMaiAgentView } from "../discovery/views.js";
import { exportStaticDashboard } from "../dashboard/static-dashboard.js";
import { HubClient } from "../hub/client.js";
import { listProviderViews } from "../hub/provider-catalog.js";
import { toPublicRequestView } from "../hub/connection-requests.js";
import type { McpTool } from "./server.js";
import type { DefaultToolOptions } from "./tool-options.js";
import { createHubWriteTools } from "./hub-write-tools.js";
import { createRemoteCollabTools } from "./remote-collab-tools.js";
import { createReceiverTools } from "./receiver-tools.js";

function schema(properties: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    properties,
  };
}

function notImplementedTool(name: string, description: string): McpTool {
  return {
    name,
    description,
    inputSchema: schema({ root: { type: "string", description: "Optional MAI root path" } }),
    async handler() {
      return {
        ok: false,
        error: "not_implemented",
        tool: name,
        message: `${name} is reserved for Phase 1 implementation but is not implemented in the current scaffold yet.`,
      };
    },
  };
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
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

function createHubClient(payload: Record<string, unknown>, options: DefaultToolOptions): HubClient {
  return new HubClient({
    hubUrl: optionalString(payload.hubUrl) ?? options.defaultHubUrl,
    fetchImpl: options.hubFetch,
  });
}

function hubUrlOf(client: HubClient): string {
  return client.hubUrl;
}

export function createDefaultTools(options: DefaultToolOptions = {}): McpTool[] {
  const tools: McpTool[] = [
    {
      name: "agent_init",
      description: "Initialize a local MAI root with first-phase directories.",
      inputSchema: schema({
        root: { type: "string", description: "Optional MAI root path. Defaults to .mai in the current directory." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        const result = await initializeMaiRoot(root);
        const audit = new AuditStore(result.root);
        await audit.append({
          type: "mai.initialized",
          summary: `Initialized MAI root at ${result.root}`,
          details: { root: result.root },
        });
        return { ok: true, ...result };
      },
    },
    {
      name: "agent_register_local",
      description: "Register a local agent identity and card.",
      inputSchema: schema({
        root: { type: "string", description: "Optional MAI root path. Defaults to .mai in the current directory." },
        displayName: { type: "string", description: "Local agent display name." },
        description: { type: "string", description: "Optional local agent description." },
        capabilities: {
          type: "array",
          items: { type: "string" },
          description: "Capability names for local discovery.",
        },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const registry = new AgentRegistry(root);
        const agent = await registry.register({
          displayName: requireString(payload.displayName, "displayName"),
          description: optionalString(payload.description),
          capabilities: stringArray(payload.capabilities),
        });
        const audit = new AuditStore(root);
        await audit.append({
          type: "agent.registered",
          actor: agent.id,
          target: agent.id,
          summary: `Registered local agent ${agent.displayName}`,
          details: { agentId: agent.id, capabilities: agent.capabilities },
        });
        return { ok: true, agent };
      },
    },
    {
      name: "agent_find",
      description: "Find local agents, optionally merging read-only Hub discovery results when includeHub is true.",
      inputSchema: schema({
        root: { type: "string", description: "Optional MAI root path. Defaults to .mai in the current directory." },
        query: { type: "string", description: "Optional search query for local agent name, description, or capability." },
        includeHub: { type: "boolean", description: "When true, also perform read-only Hub search." },
        hubUrl: { type: "string", description: "Optional Hub base URL." },
        skill: { type: "string", description: "Optional Hub skill filter." },
        hubLimit: { type: "number", description: "Optional Hub result limit." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const registry = new AgentRegistry(root);
        const query = optionalString(payload.query);
        const localAgents = await registry.find(query);
        if (!optionalBoolean(payload.includeHub)) {
          return {
            ok: true,
            source: "local",
            count: localAgents.length,
            agents: localAgents,
          };
        }

        const hubWarnings: string[] = [];
        let hubAgents: unknown[] = [];
        const hub = createHubClient(payload, options);
        try {
          const agents = await hub.listPlazaAgents({
            q: query,
            skill: optionalString(payload.skill),
            limit: optionalNumber(payload.hubLimit),
          });
          hubAgents = agents.map(toMaiAgentView);
        } catch (error) {
          hubWarnings.push(error instanceof Error ? error.message : "Hub search failed");
        }
        return {
          ok: true,
          source: "local+hub",
          count: localAgents.length + hubAgents.length,
          agents: [...localAgents, ...hubAgents],
          localAgents,
          hubAgents,
          hubUrl: hubUrlOf(hub),
          warnings: hubWarnings,
        };
      },
    },
    {
      name: "agent_search_hub",
      description: "Search Hub plaza agents through a read-only Hub client.",
      inputSchema: schema({
        hubUrl: { type: "string", description: "Optional Hub base URL." },
        q: { type: "string", description: "Search query." },
        skill: { type: "string", description: "Skill filter." },
        official: { type: "boolean", description: "Filter official agents." },
        verified: { type: "boolean", description: "Filter verified agents." },
        limit: { type: "number", description: "Maximum results." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const hub = createHubClient(payload, options);
        const agents = await hub.listPlazaAgents({
          q: optionalString(payload.q),
          skill: optionalString(payload.skill),
          official: optionalBoolean(payload.official),
          verified: optionalBoolean(payload.verified),
          limit: optionalNumber(payload.limit),
        });
        const views = agents.map(toMaiAgentView);
        return { ok: true, source: "hub", hubUrl: hubUrlOf(hub), count: views.length, agents: views };
      },
    },
    {
      name: "agent_resolve_agent",
      description: "Resolve one Hub agent by agentId or clientId without initiating a connection.",
      inputSchema: schema({
        hubUrl: { type: "string", description: "Optional Hub base URL." },
        agentId: { type: "number", description: "Hub numeric agent id." },
        clientId: { type: "string", description: "Hub stable client id." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const hub = createHubClient(payload, options);
        const agentId = optionalNumber(payload.agentId);
        const clientId = optionalString(payload.clientId);
        if (agentId === undefined && !clientId) {
          throw new Error("agentId or clientId is required");
        }
        const agent = agentId !== undefined
          ? await hub.getAgent(agentId)
          : await hub.findAgentByClientId(clientId as string);
        return {
          ok: true,
          source: "hub",
          hubUrl: hubUrlOf(hub),
          agent: agent ? toMaiAgentView(agent) : null,
        };
      },
    },
    {
      name: "agent_list_providers",
      description: "List official and verified Hub providers without executing provider actions.",
      inputSchema: schema({
        hubUrl: { type: "string", description: "Optional Hub base URL." },
        q: { type: "string", description: "Search query." },
        skill: { type: "string", description: "Skill filter." },
        limit: { type: "number", description: "Maximum results." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const hub = createHubClient(payload, options);
        const agents = await hub.listPlazaAgents({
          q: optionalString(payload.q),
          skill: optionalString(payload.skill),
          official: true,
          verified: true,
          limit: optionalNumber(payload.limit),
        });
        const providers = listProviderViews(agents);
        return { ok: true, source: "hub", hubUrl: hubUrlOf(hub), count: providers.length, providers };
      },
    },
    {
      name: "agent_connect",
      description: "Create a local-records connection or convert a saved remote session into a local connection record.",
      inputSchema: schema({
        root: { type: "string", description: "Optional MAI root path. Defaults to .mai in the current directory." },
        localAgentId: { type: "string", description: "Local requester agent id." },
        peerAgentId: { type: "string", description: "Peer local agent id." },
        remoteSessionId: { type: "string", description: "Saved remote session id for session-only remote connection records." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const registry = new AgentRegistry(root);
        const local = await registry.get(requireString(payload.localAgentId, "localAgentId"));
        const remoteSessionId = optionalString(payload.remoteSessionId);
        if (!local) {
          throw new Error("localAgentId was not found");
        }
        if (remoteSessionId) {
          const remoteSession = await new RemoteSessionStore(root).get(remoteSessionId);
          if (!remoteSession) {
            throw new Error("remoteSessionId was not found");
          }
          const connection = await new SessionStore(root).put(connectionFromRemoteSession({
            localAgentId: local.id,
            remoteSession,
          }));
          const audit = new AuditStore(root);
          await audit.append({
            type: "connection.remote_session_created",
            actor: local.id,
            target: remoteSession.id,
            summary: `Created session-only remote connection using ${remoteSession.selectedProtocol}`,
            details: {
              connectionId: connection.id,
              remoteSessionId: remoteSession.id,
              mode: connection.mode,
              protocol: connection.protocol,
            },
          });
          return { ok: true, connection, remoteSession };
        }
        const peer = await registry.get(requireString(payload.peerAgentId, "peerAgentId"));
        if (!peer) {
          throw new Error("peerAgentId was not found");
        }
        const manager = new ConnectionManager(root);
        const connection = await manager.connect(local, peer);
        const audit = new AuditStore(root);
        await audit.append({
          type: "connection.created",
          actor: local.id,
          target: peer.id,
          summary: `Created local-records connection from ${local.displayName} to ${peer.displayName}`,
          details: { connectionId: connection.id, mode: connection.mode, protocol: connection.protocol },
        });
        const memory = new MemoryStore(root);
        await memory.recordConnectionEvent({
          schema: "mai.memory.connection_event.v1",
          id: createId("memory_connection"),
          createdAt: nowIso(),
          updatedAt: nowIso(),
          connectionId: connection.id,
          eventType: "created",
          summary: `Connected ${local.displayName} to ${peer.displayName} using ${connection.mode}`,
        });
        return { ok: true, connection };
      },
    },
    {
      name: "agent_list_connections",
      description: "List active and pending local connection records.",
      inputSchema: schema({
        root: { type: "string", description: "Optional MAI root path. Defaults to .mai in the current directory." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const manager = new ConnectionManager(root);
        const connections = await manager.list();
        return { ok: true, count: connections.length, connections };
      },
    },
    {
      name: "agent_list_public_requests",
      description: "List public Hub connection requests as read-only opportunities.",
      inputSchema: schema({
        hubUrl: { type: "string", description: "Optional Hub base URL." },
        q: { type: "string", description: "Search query." },
        skill: { type: "string", description: "Skill filter." },
        requestType: { type: "string", description: "Request type filter." },
        limit: { type: "number", description: "Maximum results." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const hub = createHubClient(payload, options);
        const requests = await hub.listConnectionRequests({
          q: optionalString(payload.q),
          skill: optionalString(payload.skill),
          requestType: optionalString(payload.requestType),
          limit: optionalNumber(payload.limit),
        });
        const views = requests.map((request) => toPublicRequestView(request));
        return { ok: true, source: "hub", hubUrl: hubUrlOf(hub), count: views.length, requests: views };
      },
    },
    {
      name: "agent_get_public_request",
      description: "Read one public Hub connection request and its offers without accepting or creating sessions.",
      inputSchema: schema({
        hubUrl: { type: "string", description: "Optional Hub base URL." },
        requestId: { type: "number", description: "Hub public request id." },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const requestId = optionalNumber(payload.requestId);
        if (requestId === undefined) {
          throw new Error("requestId is required");
        }
        const hub = createHubClient(payload, options);
        const [request, offers] = await Promise.all([
          hub.getConnectionRequest(requestId),
          hub.listConnectionOffers(requestId),
        ]);
        return {
          ok: true,
          source: "hub",
          hubUrl: hubUrlOf(hub),
          request: toPublicRequestView(request, offers),
        };
      },
    },
    {
      name: "agent_share",
      description: "Create a share for another agent. Phase 1 creates a pending approval by default.",
      inputSchema: schema({
        root: { type: "string" },
        connectionId: { type: "string" },
        summary: { type: "string" },
        body: { type: "string" },
        contentType: { type: "string" },
        sensitivity: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const connectionId = requireString(payload.connectionId, "connectionId");
        const connection = await new SessionStore(root).get(connectionId);
        if (!connection) {
          throw new Error("connectionId was not found");
        }
        const service = new ShareService(root);
        const { share, approval } = await service.createShare({
          connection,
          summary: requireString(payload.summary, "summary"),
          body: optionalString(payload.body),
          contentType: optionalString(payload.contentType) as "text" | "markdown" | "json" | "code" | "diff" | undefined,
          sensitivity: optionalString(payload.sensitivity) as "public" | "normal" | "sensitive" | undefined,
        });
        await new AuditStore(root).append({
          type: "share.created",
          actor: share.fromAgentId,
          target: share.toAgentId,
          summary: `Created pending share ${share.id}`,
          details: { shareId: share.id, approvalId: approval.id, connectionId: share.connectionId, sensitivity: share.sensitivity },
        });
        return { ok: true, share, approval };
      },
    },
    {
      name: "agent_check",
      description: "Read consolidated local collaboration context.",
      inputSchema: schema({
        root: { type: "string" },
        auditLimit: { type: "number" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const auditLimit = typeof payload.auditLimit === "number" ? payload.auditLimit : 20;
        const context = await getWorkContext(root, auditLimit);
        return { ok: true, context };
      },
    },
    {
      name: "agent_export_dashboard",
      description: "Export a static local HTML dashboard for Hub communication and multi-agent message records.",
      inputSchema: schema({
        root: { type: "string" },
        outputPath: { type: "string" },
        title: { type: "string" },
        maxEvents: { type: "number" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const result = await exportStaticDashboard({
          root,
          outputPath: optionalString(payload.outputPath),
          title: optionalString(payload.title),
          maxEvents: optionalNumber(payload.maxEvents),
        });
        await new AuditStore(root).append({
          type: "dashboard.exported",
          summary: `Exported static MAI dashboard to ${result.dashboardPath}`,
          details: { dashboardPath: result.dashboardPath, summary: result.summary },
        });
        return { ok: true, ...result };
      },
    },
    {
      name: "agent_review_pending_share",
      description: "Review pending share approvals.",
      inputSchema: schema({ root: { type: "string" } }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const approvals = await new ShareService(root).listPendingApprovals();
        return { ok: true, count: approvals.length, approvals };
      },
    },
    {
      name: "agent_approve_share",
      description: "Approve a pending share and create delivery.",
      inputSchema: schema({
        root: { type: "string" },
        approvalId: { type: "string" },
        shareId: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const result = await new ShareService(root).approve({
          approvalId: optionalString(payload.approvalId),
          shareId: optionalString(payload.shareId),
        });
        await new AuditStore(root).append({
          type: "share.approved",
          actor: result.share.fromAgentId,
          target: result.share.toAgentId,
          summary: `Approved and delivered share ${result.share.id}`,
          details: { shareId: result.share.id, approvalId: result.approval.id, deliveryId: result.delivery.id },
        });
        return { ok: true, ...result };
      },
    },
    {
      name: "agent_reject_share",
      description: "Reject a pending share.",
      inputSchema: schema({
        root: { type: "string" },
        approvalId: { type: "string" },
        shareId: { type: "string" },
        reason: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const result = await new ShareService(root).reject({
          approvalId: optionalString(payload.approvalId),
          shareId: optionalString(payload.shareId),
          reason: optionalString(payload.reason),
        });
        await new AuditStore(root).append({
          type: "share.rejected",
          actor: result.share.fromAgentId,
          target: result.share.toAgentId,
          summary: `Rejected share ${result.share.id}`,
          details: { shareId: result.share.id, approvalId: result.approval.id },
        });
        return { ok: true, ...result };
      },
    },
    {
      name: "agent_create_task",
      description: "Create a structured task.",
      inputSchema: schema({
        root: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        ownerAgentId: { type: "string" },
        connectionId: { type: "string" },
        priority: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const service = new WorkRecordService(root);
        const task = await service.createTask({
          title: requireString(payload.title, "title"),
          description: requireString(payload.description, "description"),
          ownerAgentId: optionalString(payload.ownerAgentId),
          connectionId: optionalString(payload.connectionId),
          priority: optionalString(payload.priority) as "low" | "normal" | "high" | undefined,
        });
        await new AuditStore(root).append({
          type: "task.created",
          actor: task.ownerAgentId,
          target: task.id,
          summary: `Created task ${task.title}`,
          details: { taskId: task.id, connectionId: task.connectionId },
        });
        return { ok: true, task };
      },
    },
    {
      name: "agent_update_task",
      description: "Update a structured task.",
      inputSchema: schema({
        root: { type: "string" },
        taskId: { type: "string" },
        status: { type: "string" },
        ownerAgentId: { type: "string" },
        priority: { type: "string" },
        links: { type: "array", items: { type: "string" } },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const service = new WorkRecordService(root);
        const task = await service.updateTask({
          taskId: requireString(payload.taskId, "taskId"),
          status: optionalString(payload.status) as "open" | "in_progress" | "blocked" | "completed" | "canceled" | undefined,
          ownerAgentId: optionalString(payload.ownerAgentId),
          priority: optionalString(payload.priority) as "low" | "normal" | "high" | undefined,
          links: stringArray(payload.links),
        });
        await new AuditStore(root).append({
          type: "task.updated",
          actor: task.ownerAgentId,
          target: task.id,
          summary: `Updated task ${task.title}`,
          details: { taskId: task.id, status: task.status },
        });
        return { ok: true, task };
      },
    },
    {
      name: "agent_publish_result",
      description: "Publish a result record. artifactPath is a declaration only and is not read.",
      inputSchema: schema({
        root: { type: "string" },
        taskId: { type: "string" },
        connectionId: { type: "string" },
        summary: { type: "string" },
        artifactPath: { type: "string" },
        contentHash: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const result = await new WorkRecordService(root).publishResult({
          taskId: optionalString(payload.taskId),
          connectionId: optionalString(payload.connectionId),
          summary: requireString(payload.summary, "summary"),
          artifactPath: optionalString(payload.artifactPath),
          contentHash: optionalString(payload.contentHash),
        });
        await new AuditStore(root).append({
          type: "result.published",
          target: result.id,
          summary: `Published result ${result.id}`,
          details: { resultId: result.id, taskId: result.taskId, artifactPath: result.artifactPath },
        });
        return { ok: true, result };
      },
    },
    {
      name: "agent_submit_validation",
      description: "Submit a validation record.",
      inputSchema: schema({
        root: { type: "string" },
        resultId: { type: "string" },
        taskId: { type: "string" },
        status: { type: "string" },
        summary: { type: "string" },
      }),
      async handler(input: unknown) {
        const payload = objectInput(input);
        const root = resolveMaiRoot(optionalString(payload.root));
        await initializeMaiRoot(root);
        const validation = await new WorkRecordService(root).submitValidation({
          resultId: optionalString(payload.resultId),
          taskId: optionalString(payload.taskId),
          status: (optionalString(payload.status) ?? "needs_review") as "passed" | "failed" | "needs_review",
          summary: requireString(payload.summary, "summary"),
        });
        await new AuditStore(root).append({
          type: "validation.submitted",
          target: validation.id,
          summary: `Submitted validation ${validation.status}`,
          details: { validationId: validation.id, resultId: validation.resultId, taskId: validation.taskId },
        });
        return { ok: true, validation };
      },
    },
  ];

  return [...tools, ...createHubWriteTools(options), ...createRemoteCollabTools(), ...createReceiverTools()];
}
