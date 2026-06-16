import readline from "node:readline";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler(input: unknown): Promise<unknown>;
}

export interface McpServerOptions {
  name: string;
  version: string;
  tools: McpTool[];
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
}

function success(id: JsonRpcRequest["id"], result: unknown): string {
  return `${JSON.stringify({ jsonrpc: "2.0", id: id ?? null, result })}\n`;
}

function failure(id: JsonRpcRequest["id"], code: number, message: string): string {
  return `${JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } })}\n`;
}

function toolView(tool: McpTool): Record<string, unknown> {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
  };
}

export async function startMcpServer(options: McpServerOptions): Promise<void> {
  const tools = new Map(options.tools.map((tool) => [tool.name, tool]));
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Number.POSITIVE_INFINITY,
  });

  for await (const line of rl) {
    const cleanLine = line.replace(/^\uFEFF/, "");
    if (!cleanLine.trim()) {
      continue;
    }
    let request: JsonRpcRequest;
    try {
      request = JSON.parse(cleanLine) as JsonRpcRequest;
    } catch {
      process.stdout.write(failure(null, -32700, "Parse error"));
      continue;
    }

    try {
      if (request.method === "initialize") {
        process.stdout.write(success(request.id, {
          protocolVersion: "2025-06-18",
          serverInfo: { name: options.name, version: options.version },
          capabilities: { tools: {} },
        }));
      } else if (request.method === "notifications/initialized") {
        continue;
      } else if (request.method === "tools/list") {
        process.stdout.write(success(request.id, { tools: [...tools.values()].map(toolView) }));
      } else if (request.method === "tools/call") {
        const params = request.params as { name?: string; arguments?: unknown } | undefined;
        const toolName = params?.name;
        if (!toolName || !tools.has(toolName)) {
          process.stdout.write(failure(request.id, -32602, `Unknown tool: ${toolName ?? "(missing)"}`));
          continue;
        }
        const result = await tools.get(toolName)!.handler(params?.arguments ?? {});
        process.stdout.write(success(request.id, {
          content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result, null, 2) }],
          structuredContent: result,
        }));
      } else {
        process.stdout.write(failure(request.id, -32601, "Method not found"));
      }
    } catch (error) {
      process.stdout.write(failure(request.id, -32603, error instanceof Error ? error.message : String(error)));
    }
  }
}
