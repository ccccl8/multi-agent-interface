export class McpTransport {
  async callTool(): Promise<never> {
    throw new Error("McpTransport is a Phase 1 stub and must not invoke external MCP providers.");
  }
}
