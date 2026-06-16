import { startMcpServer } from "./mcp/server.js";
import { createDefaultTools } from "./mcp/tools.js";

function printHelp(): void {
  process.stdout.write(`multi-agent-interface

Usage:
  multi-agent-interface          Start the MCP stdio server
  multi-agent-interface --help   Print this help

Phase 5 starts a local-first MCP server with Hub session establishment, local
remote envelopes, ask/reply threads, receiver tools, mock delivery, and
explicit real MAI-envelope-over-HTTP delivery. Hub relay, provider actions,
C2B/payment flows, desktop packaging, memory sync, and remote file/audit access
remain unavailable.
`);
}

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  printHelp();
} else {
  await startMcpServer({
    name: "multi-agent-interface",
    version: "0.1.0",
    tools: createDefaultTools(),
  });
}
