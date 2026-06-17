<p align="center">
  <img src="./assets/MAI.png" alt="Multi-Agent Interface logo" width="180">
</p>

# Multi-Agent Interface

`multi-agent-interface` is a local-first MCP server for connecting agents through approved collaboration records.

Phase 1 focused on the architecture and local collaboration loop:

- local MAI root initialization
- local agent registration and discovery
- local connection records
- share approval and delivery records
- task, result, validation, and audit records
- adapter boundaries for Hub, A2A, MCP, HTTP actions, and future relay

Phase 2 adds read-only Hub understanding:

- Hub client DTOs with injectable `fetch` for tests
- Hub plaza agent search and resolution
- `openclaw-connect/1` descriptor normalization
- official/verified provider catalog views
- public connection request and offer browsing
- `claw-crony` and legacy MAI compatibility mapping boundaries
- optional Hub merge for `agent_find`

Phase 3 adds Hub session establishment:

- local Hub identity/keyring with public identity export
- `openclaw-connect/1` descriptor building from explicit endpoints
- Hub agent registration and presence update
- Hub generic match creation
- public request create/offer/accept write path
- accepted Hub sessions copied into local remote session records
- `agent_connect` can convert saved remote sessions into local connection records

Phase 4 adds a remote communication alpha on top of those local remote sessions:

- local thread/message records for ask/reply collaboration
- remote envelope records for `message.ask`, `message.reply`, `share.deliver`, and `share.ack`
- remote delivery records with `pending`, `delivered`, `failed`, and `received` states
- `agent_ask` and `agent_reply` MCP tools
- mock remote transport for `remote-mai-bridge` connections
- pending/stub behavior for `a2a-session` and other future remote transports
- inbound policy checks that reject remote approval, file, audit, memory, provider action, payment, purchase, and credential operations
- local-only A2A handshake payload and token record preparation

Phase 5 adds the first real remote communication MVP:

- localhost HTTP receiver for signed `mai.remote_envelope.v1` payloads
- `agent_start_receiver`, `agent_receiver_status`, `agent_stop_receiver`, and `agent_send_pending`
- real HTTP delivery mode for `agent_ask` and `agent_reply`
- signed outbound envelopes with Ed25519 proof and nonce/expiry checks
- inbound connection/session linkage, replay protection, policy checks, and thread merge
- two-instance local tests proving ask/reply across two MAI roots and two receivers

Hub relay, business-provider action execution, C2B actions, payment, desktop packaging, and advanced memory sync are intentionally out of scope.

## Development

```powershell
npm install
npm run check
npm test
npm run build
```

Start the MCP stdio server:

```powershell
npm run build
node dist/src/index.js
```

Print CLI help:

```powershell
node dist/src/index.js --help
```

## MCP Configuration Example

```json
{
  "mcpServers": {
    "multi-agent-interface": {
      "command": "node",
      "args": ["C:/path/to/MAI/multi-agent-interface/dist/src/index.js"]
    }
  }
}
```

## Hub Configuration

Hub read tools accept an optional `hubUrl` argument. If omitted, the client defaults to:

```text
https://www.clawcrony.com
```

Tests inject a mock `fetch` implementation and do not require a live Hub.

## Hub Write Configuration

Hub write tools also accept an optional `hubUrl`; otherwise they use the saved Hub registration URL or default Hub URL.

Hub identity data is stored under the selected MAI root:

```text
.mai/
  identity/
    hub-identity.json
    hub-registration.json
```

Tool responses expose only public identity fields. Bearer tokens are requested through Hub challenge/verify only for the current operation and are not persisted.

## Phase 5 Limitations

- Hub read tools remain read-only.
- Hub write access is explicit per tool call; `agent_find` remains local-only unless `includeHub` is `true`.
- Hub failures in `agent_find` return local results plus a warning instead of failing local search.
- Real delivery is explicit per `agent_ask` / `agent_reply` call through `deliveryMode: "real"`.
- Receiver defaults to localhost and does not provide NAT traversal, WebRTC, public relay, or automatic port mapping.
- The implemented real transport is MAI envelope over HTTP; it is not a complete official A2A task lifecycle.
- No real MCP-provider invocation.
- No Hub relay.
- `remote-mai-bridge` defaults to mock delivery unless real delivery is explicitly selected.
- `a2a-session` can use MAI-compatible HTTP delivery only when an endpoint is explicitly configured; otherwise it remains pending/failed.
- No official/provider action execution.
- No C2B action execution.
- No payment, purchase, booking, credential, or account mutation.
- No desktop GUI.
- Local memory is reserved for consent and connection metadata only.
- Message bodies are explicit tool input only. MAI does not read file paths passed as text.

## Implemented MCP Tools

The server exposes these product-level tools:

```text
agent_init
agent_register_local
agent_get_identity
agent_register_hub
agent_update_presence
agent_find
agent_search_hub
agent_resolve_agent
agent_list_providers
agent_match
agent_connect
agent_list_connections
agent_list_public_requests
agent_get_public_request
agent_post_request
agent_offer_help
agent_accept_offer
agent_ask
agent_reply
agent_start_receiver
agent_receiver_status
agent_stop_receiver
agent_send_pending
agent_share
agent_check
agent_review_pending_share
agent_approve_share
agent_reject_share
agent_create_task
agent_update_task
agent_publish_result
agent_submit_validation
```

The Hub tools are read-only:

- `agent_search_hub`: search public Hub plaza agents.
- `agent_resolve_agent`: resolve one Hub agent by `agentId` or `clientId`.
- `agent_list_providers`: list official and verified providers and their declared actions/policies.
- `agent_list_public_requests`: browse public connection requests.
- `agent_get_public_request`: read one public request with its offers.

The Hub write/session tools are session-establishment only:

- `agent_get_identity`: create/read local Hub public identity.
- `agent_register_hub`: register a local MAI agent and publish its descriptor.
- `agent_update_presence`: update the registered agent presence on Hub.
- `agent_match`: create a Hub generic match and store a remote session candidate.
- `agent_post_request`: publish a public Hub request.
- `agent_offer_help`: submit an offer with a descriptor snapshot.
- `agent_accept_offer`: accept an offer and copy the Hub session locally.

The remote communication tools are local-record, mock-transport, and explicit real-delivery tools:

- `agent_ask`: create or reuse a thread for a saved remote connection, append an ask message, build an outbound remote envelope, and record delivery.
- `agent_reply`: append a reply to a thread, build a reply envelope, and record delivery.
- `agent_start_receiver`: start the local HTTP receiver, returning a localhost `/mai/envelope` endpoint.
- `agent_receiver_status`: read receiver status and counters.
- `agent_stop_receiver`: stop the local receiver for the selected MAI root.
- `agent_send_pending`: retry pending outbound remote deliveries when an endpoint is configured.

For `remote-mai-bridge` connections, delivery defaults to mock success/failure. Passing `deliveryMode: "real"` signs the envelope and sends it to the receiver endpoint declared in connection metadata or the remote descriptor. For `a2a-session` and other future protocols, delivery remains pending or failed unless an explicit MAI-compatible endpoint is available; MAI does not pretend a real remote peer received the message.

## Local Storage

By default, MAI writes under `.mai/` in the current working directory unless a tool call provides a `root` argument.

```text
.mai/
  registry.json
  audit.log
  agents/
  identity/
  connections/
  shares/
  approvals/
  deliveries/
  tasks/
  results/
  validations/
  sessions/
  threads/
  messages/
  remote-envelopes/
  remote-deliveries/
  replay/
  memory/
```

`artifactPath` fields are declarations only. MAI does not read project files unless a future tool explicitly receives content from the caller.

## Architecture

```text
src/
  mcp/             MCP stdio server and product tool registry
  core/            ids, paths, storage, audit, validation, memory placeholder
  identity/        local identities and agent registry
  connection/      local connection records and protocol selection
  collaboration/   shares, approvals, tasks, results, validations, work context
  bridge/          remote envelopes, delivery records, inbound policy, inbound handler
  server/          localhost receiver for signed remote envelopes
  security/        envelope signing, verification, and replay protection
  transports/      local-records, mock remote transport, HTTP remote transport, and future stubs
  handshake/       local-only A2A handshake payload and token preparation
  hub/             Hub client, auth, registration, provider catalog, and request models
  discovery/       Hub/local discovery views
  adapters/        Hub, claw-crony, and legacy MAI stubs/mapping boundaries
```

The always-local collaboration mode remains `local-records`. Remote modes can express and audit a remote message chain locally, exercise mock delivery, or explicitly send signed MAI envelopes to a configured localhost/HTTP receiver. Hub relay, provider action execution, remote MCP invocation, payment, C2B flows, file reads, and memory sync remain disabled.
