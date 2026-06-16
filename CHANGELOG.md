# Changelog

All notable changes to `multi-agent-interface` will be documented in this file.

## 0.1.0 - 2026-06-17

### Added

- Initial MAI MCP server scaffold with local-first storage, audit log, and product-level MCP tool registry.
- Local agent registration, discovery, local connection records, and collaboration context via `agent_check`.
- Share approval flow with pending approvals, approval/rejection, and delivery records.
- Task, result, and validation records for structured local collaboration.
- Hub read models for plaza search, agent resolution, provider catalog views, and public request browsing.
- Hub identity/keyring, Hub registration, presence updates, generic match creation, and public request/offer/accept session establishment.
- Remote session and connection records derived from accepted Hub sessions.
- Thread/message records and remote envelope/delivery records for ask/reply collaboration.
- `agent_ask` and `agent_reply` tools with mock, pending, and explicit real delivery modes.
- Local HTTP receiver for signed MAI remote envelopes.
- Receiver MCP tools: `agent_start_receiver`, `agent_receiver_status`, `agent_stop_receiver`, and `agent_send_pending`.
- HTTP remote transport for MAI envelope delivery to configured receiver endpoints.
- Ed25519 envelope signing, signature verification, expiry checks, nonce replay protection, and inbound connection linkage checks.
- Inbound policy and handler for safe ask/reply envelope receipt, thread merge, delivery records, and audit events.
- Compatibility mapping boundaries for `claw-crony` and legacy `multi-agent-interface` concepts.
- Local tests covering local collaboration, Hub mock flows, receiver behavior, real two-instance ask/reply, security rejection paths, and MCP smoke behavior.

### Security

- Remote inbound envelopes cannot approve shares, read files, read audit/memory, execute provider actions, or perform payment/purchase/booking/credential operations.
- Tool responses and audit records redact token, authorization, cookie, secret, and private-key material.
- Real remote delivery is explicit and endpoint-based; Hub relay, provider actions, remote MCP invocation, memory sync, C2B flows, and payment flows are not enabled.

### Notes

- This is the first repository commit for the MAI TypeScript implementation.
- The current real transport is MAI envelope over HTTP and is not a complete official A2A task lifecycle.
