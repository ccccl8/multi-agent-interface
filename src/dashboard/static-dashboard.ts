import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { AuditStore, redactSecrets } from "../core/audit.js";
import { assertInsideRoot, rootPath } from "../core/paths.js";
import { getWorkContext, type WorkContext } from "../collaboration/work-context.js";
import { RemoteSessionStore } from "../connection/remote-session-store.js";
import { HubRegistrationStore, type HubRegistrationRecord } from "../hub/registration.js";

export interface ExportDashboardInput {
  root: string;
  outputPath?: string;
  title?: string;
  maxEvents?: number;
}

export interface ExportDashboardResult {
  dashboardPath: string;
  title: string;
  summary: DashboardSummary;
}

interface DashboardSummary {
  agents: number;
  connections: number;
  remoteSessions: number;
  threads: number;
  messages: number;
  remoteEnvelopes: number;
  remoteDeliveries: number;
  hubEvents: number;
  errors: number;
}

interface DashboardMessage {
  id: string;
  timestamp: string;
  channel: "hub" | "agent" | "system";
  from: string;
  to: string;
  direction: "outbound" | "inbound" | "local";
  title: string;
  body?: string;
  status?: string;
  details?: unknown;
}

interface DashboardData {
  title: string;
  generatedAt: string;
  root: string;
  registration: HubRegistrationRecord | null;
  summary: DashboardSummary;
  agents: unknown[];
  connections: unknown[];
  remoteSessions: unknown[];
  threads: unknown[];
  messages: unknown[];
  remoteEnvelopes: unknown[];
  remoteDeliveries: unknown[];
  timeline: DashboardMessage[];
}

function defaultOutputPath(root: string): string {
  return rootPath(root, "reports", "mai-dashboard.html");
}

function resolveOutputPath(root: string, outputPath?: string): string {
  if (!outputPath?.trim()) {
    return defaultOutputPath(root);
  }
  const target = path.isAbsolute(outputPath)
    ? path.resolve(outputPath)
    : rootPath(root, outputPath);
  assertInsideRoot(root, target);
  return target;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringField(value: unknown, key: string): string | undefined {
  const entry = asRecord(value)[key];
  return typeof entry === "string" ? entry : undefined;
}

function idField(value: unknown, key: string): string | undefined {
  const entry = asRecord(value)[key];
  if (typeof entry === "string") {
    return entry;
  }
  if (typeof entry === "number") {
    return String(entry);
  }
  return undefined;
}

function displayAgent(value: string | undefined, fallback: string): string {
  if (!value) {
    return fallback;
  }
  if (value.startsWith("agent_")) {
    return `Agent ${value.slice(6, 14)}`;
  }
  if (value.startsWith("hub:")) {
    return `Hub Agent ${value.slice(4)}`;
  }
  return value;
}

function statusFromDetails(details: unknown): string | undefined {
  const record = asRecord(details);
  const status = record.status ?? record.presenceStatus ?? record.moderationStatus;
  return typeof status === "string" ? status : undefined;
}

function messageFromAudit(event: Record<string, unknown>): DashboardMessage {
  const type = String(event.type ?? "audit");
  const isHub = type.startsWith("hub.");
  const isError = /fail|error|reject|blocked/i.test(type) || /fail|error|reject|blocked/i.test(String(event.summary ?? ""));
  return {
    id: String(event.id ?? `${type}-${event.timestamp ?? ""}`),
    timestamp: String(event.timestamp ?? ""),
    channel: isHub ? "hub" : "system",
    from: isHub ? displayAgent(typeof event.actor === "string" ? event.actor : undefined, "Local MAI") : "Local MAI",
    to: isHub ? "Hub" : displayAgent(typeof event.target === "string" ? event.target : undefined, "System"),
    direction: isHub ? "outbound" : "local",
    title: type,
    body: String(event.summary ?? type),
    status: isError ? "attention" : statusFromDetails(event.details),
    details: redactSecrets(event.details),
  };
}

function messageFromLocalMessage(message: unknown): DashboardMessage {
  const record = asRecord(message);
  return {
    id: String(record.id ?? "message"),
    timestamp: String(record.createdAt ?? record.updatedAt ?? ""),
    channel: "agent",
    from: displayAgent(idField(message, "fromAgentId"), "Local Agent"),
    to: displayAgent(idField(message, "toAgentId"), "Peer Agent"),
    direction: record.role === "reply" ? "inbound" : "outbound",
    title: String(record.role ?? "message"),
    body: String(record.body ?? record.summary ?? ""),
    status: stringField(message, "contentType"),
    details: redactSecrets({
      threadId: record.threadId,
      connectionId: record.connectionId,
      replyToMessageId: record.replyToMessageId,
      metadata: record.metadata,
    }),
  };
}

function messageFromEnvelope(envelope: unknown): DashboardMessage {
  const record = asRecord(envelope);
  const direction = record.direction === "inbound" ? "inbound" : "outbound";
  return {
    id: String(record.id ?? "envelope"),
    timestamp: String(record.createdAt ?? record.updatedAt ?? ""),
    channel: "agent",
    from: direction === "inbound"
      ? displayAgent(idField(envelope, "fromAgentId"), "Peer Agent")
      : displayAgent(idField(envelope, "fromAgentId"), "Local Agent"),
    to: direction === "inbound"
      ? displayAgent(idField(envelope, "toAgentId"), "Local Agent")
      : displayAgent(idField(envelope, "toAgentId"), "Peer Agent"),
    direction,
    title: String(record.type ?? "remote envelope"),
    body: typeof record.contentHash === "string" ? record.contentHash : undefined,
    status: direction,
    details: redactSecrets({
      connectionId: record.connectionId,
      sessionId: record.sessionId,
      threadId: record.threadId,
      messageId: record.messageId,
      payload: record.payload,
      auth: record.auth,
    }),
  };
}

function sortTimeline(messages: DashboardMessage[], maxEvents: number): DashboardMessage[] {
  return messages
    .filter((message) => message.timestamp)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .slice(-maxEvents);
}

function buildSummary(context: WorkContext, remoteSessions: unknown[], hubEvents: number): DashboardSummary {
  const allAudit = context.recentAudit as Record<string, unknown>[];
  const errors = [
    ...allAudit.filter((event) => /fail|error|reject|blocked/i.test(String(event.type ?? event.summary ?? ""))),
    ...context.remoteDeliveries.filter((delivery) => asRecord(delivery).status === "failed"),
  ].length;
  return {
    agents: context.counts.agents,
    connections: context.counts.connections,
    remoteSessions: remoteSessions.length,
    threads: context.counts.threads,
    messages: context.counts.messages,
    remoteEnvelopes: context.counts.remoteEnvelopes,
    remoteDeliveries: context.counts.remoteDeliveries,
    hubEvents,
    errors,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJson(value: unknown): string {
  return JSON.stringify(redactSecrets(value), null, 2)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

function renderCard(label: string, value: number | string): string {
  return `<section class="metric"><div class="metric-label">${escapeHtml(label)}</div><div class="metric-value">${escapeHtml(value)}</div></section>`;
}

function renderMessage(message: DashboardMessage): string {
  const side = message.direction === "inbound" ? "left" : message.direction === "outbound" ? "right" : "center";
  const details = message.details === undefined
    ? ""
    : `<details><summary>Details</summary><pre>${escapeHtml(JSON.stringify(message.details, null, 2))}</pre></details>`;
  return `
    <article class="message ${side} ${escapeHtml(message.channel)}">
      <header>
        <span class="route">${escapeHtml(message.from)} -> ${escapeHtml(message.to)}</span>
        <time>${escapeHtml(message.timestamp)}</time>
      </header>
      <h3>${escapeHtml(message.title)}</h3>
      ${message.body ? `<p>${escapeHtml(message.body)}</p>` : ""}
      ${message.status ? `<span class="status">${escapeHtml(message.status)}</span>` : ""}
      ${details}
    </article>`;
}

function renderCompactList(title: string, records: unknown[], emptyText: string): string {
  const rows = records.slice(0, 20).map((record) => {
    const row = asRecord(record);
    const id = row.id ?? row.agentId ?? row.clientId ?? "(no id)";
    const label = row.displayName ?? row.name ?? row.title ?? row.status ?? row.schema ?? "record";
    return `<li><strong>${escapeHtml(id)}</strong><span>${escapeHtml(label)}</span></li>`;
  }).join("");
  return `
    <section class="panel">
      <h2>${escapeHtml(title)}</h2>
      ${records.length ? `<ul class="compact-list">${rows}</ul>` : `<p class="empty">${escapeHtml(emptyText)}</p>`}
    </section>`;
}

function renderHtml(data: DashboardData): string {
  const summary = data.summary;
  const messages = data.timeline.map(renderMessage).join("");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(data.title)}</title>
  <style>
    :root { color-scheme: light; --bg: #f6f7f9; --panel: #ffffff; --text: #17202a; --muted: #687386; --line: #d9dee7; --accent: #176f6b; --hub: #244f8f; --agent: #6a4a13; --warn: #9a3412; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--text); font-family: Arial, Helvetica, sans-serif; line-height: 1.45; }
    header.hero { padding: 28px 32px 16px; border-bottom: 1px solid var(--line); background: #fff; }
    header.hero h1 { margin: 0 0 8px; font-size: 28px; letter-spacing: 0; }
    header.hero p { margin: 0; color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
    main { padding: 24px 32px 40px; max-width: 1380px; margin: 0 auto; }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .metric, .panel, .timeline { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }
    .metric { padding: 14px; }
    .metric-label { color: var(--muted); font-size: 12px; text-transform: uppercase; }
    .metric-value { font-size: 26px; font-weight: 700; margin-top: 4px; }
    .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-bottom: 20px; }
    .panel { padding: 16px; min-width: 0; }
    .panel h2, .timeline h2 { margin: 0 0 12px; font-size: 17px; }
    .compact-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .compact-list li { display: grid; gap: 2px; padding: 9px; border: 1px solid var(--line); border-radius: 6px; background: #fbfcfd; }
    .compact-list strong, .compact-list span { overflow-wrap: anywhere; }
    .compact-list span, .empty { color: var(--muted); }
    .timeline { padding: 16px; }
    .messages { display: grid; gap: 12px; }
    .message { width: 100%; padding: 13px 14px; border: 1px solid var(--line); border-left: 5px solid var(--line); border-radius: 8px; background: #fbfcfd; }
    .message.right { justify-self: stretch; border-left-color: var(--accent); background: #f1fbf9; }
    .message.left { justify-self: stretch; border-left-color: var(--hub); background: #f4f7fd; }
    .message.center { justify-self: stretch; border-left-color: #8b95a5; background: #ffffff; }
    .message header { display: flex; justify-content: space-between; gap: 16px; color: var(--muted); font-size: 12px; }
    .message h3 { margin: 8px 0 4px; font-size: 15px; }
    .message p { margin: 0 0 8px; overflow-wrap: anywhere; white-space: pre-wrap; }
    .message.hub h3 { color: var(--hub); }
    .message.agent h3 { color: var(--agent); }
    .status { display: inline-block; color: var(--accent); border: 1px solid #a6d4ce; border-radius: 999px; padding: 2px 8px; font-size: 12px; }
    details { margin-top: 9px; }
    summary { cursor: pointer; color: var(--muted); }
    pre { max-height: 260px; overflow: auto; padding: 10px; background: #101820; color: #eef4f8; border-radius: 6px; font-size: 12px; }
    script[type="application/json"] { display: none; }
    @media (max-width: 860px) { main, header.hero { padding-left: 16px; padding-right: 16px; } .grid { grid-template-columns: 1fr; } .message header { display: grid; gap: 4px; } }
  </style>
</head>
<body>
  <header class="hero">
    <h1>${escapeHtml(data.title)}</h1>
    <p>Root: ${escapeHtml(data.root)} | Generated: ${escapeHtml(data.generatedAt)}</p>
  </header>
  <main>
    <section class="metrics">
      ${renderCard("Agents", summary.agents)}
      ${renderCard("Connections", summary.connections)}
      ${renderCard("Remote Sessions", summary.remoteSessions)}
      ${renderCard("Hub Events", summary.hubEvents)}
      ${renderCard("Threads", summary.threads)}
      ${renderCard("Messages", summary.messages)}
      ${renderCard("Remote Deliveries", summary.remoteDeliveries)}
      ${renderCard("Errors", summary.errors)}
    </section>
    <section class="grid">
      ${renderCompactList("Agents", data.agents, "No local agents recorded.")}
      ${renderCompactList("Connections", data.connections, "No connections recorded.")}
      ${renderCompactList("Remote Sessions", data.remoteSessions, "No remote sessions recorded.")}
    </section>
    <section class="timeline">
      <h2>Interaction Timeline</h2>
      ${data.timeline.length ? `<div class="messages">${messages}</div>` : `<p class="empty">No Hub or agent interaction records yet.</p>`}
    </section>
  </main>
  <script id="mai-dashboard-data" type="application/json">${safeJson(data)}</script>
</body>
</html>`;
}

export async function exportStaticDashboard(input: ExportDashboardInput): Promise<ExportDashboardResult> {
  const maxEvents = Math.max(1, Math.min(input.maxEvents ?? 200, 1000));
  const title = input.title?.trim() || "MAI Local Dashboard";
  const [context, audit, registration, remoteSessions] = await Promise.all([
    getWorkContext(input.root, maxEvents),
    new AuditStore(input.root).list(),
    new HubRegistrationStore(input.root).read(),
    new RemoteSessionStore(input.root).list(),
  ]);
  const auditMessages = audit.map((event) => messageFromAudit(event as unknown as Record<string, unknown>));
  const localMessages = context.messages.map(messageFromLocalMessage);
  const envelopeMessages = context.remoteEnvelopes.map(messageFromEnvelope);
  const hubEvents = audit.filter((event) => event.type.startsWith("hub.")).length;
  const data: DashboardData = {
    title,
    generatedAt: new Date().toISOString(),
    root: input.root,
    registration,
    summary: buildSummary({ ...context, recentAudit: audit }, remoteSessions, hubEvents),
    agents: redactSecrets(context.agents) as unknown[],
    connections: redactSecrets(context.connections) as unknown[],
    remoteSessions: redactSecrets(remoteSessions) as unknown[],
    threads: redactSecrets(context.threads) as unknown[],
    messages: redactSecrets(context.messages) as unknown[],
    remoteEnvelopes: redactSecrets(context.remoteEnvelopes) as unknown[],
    remoteDeliveries: redactSecrets(context.remoteDeliveries) as unknown[],
    timeline: sortTimeline([...auditMessages, ...localMessages, ...envelopeMessages], maxEvents),
  };
  const dashboardPath = resolveOutputPath(input.root, input.outputPath);
  await mkdir(path.dirname(dashboardPath), { recursive: true });
  await writeFile(dashboardPath, renderHtml(data), "utf8");
  return { dashboardPath, title, summary: data.summary };
}
