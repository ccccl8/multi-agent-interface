import http, { type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { initializeMaiRoot } from "../core/paths.js";
import { handleInboundEnvelope, type InboundReceipt } from "../bridge/inbound-handler.js";
import type { SignedRemoteEnvelope } from "../security/session-auth.js";

export interface ReceiverStatus {
  running: boolean;
  root: string;
  host: string;
  port?: number;
  endpoint?: string;
  received: number;
  rejected: number;
  duplicates: number;
  lastError?: string;
}

export interface ReceiverHandle {
  readonly root: string;
  status(): ReceiverStatus;
  stop(): Promise<void>;
}

const receivers = new Map<string, ReceiverHandle>();

function jsonResponse(response: ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage, limitBytes = 256 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > limitBytes) {
      throw new Error("request body is too large");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function startReceiver(input: {
  root: string;
  host?: string;
  port?: number;
}): Promise<ReceiverHandle> {
  await initializeMaiRoot(input.root);
  const existing = receivers.get(input.root);
  if (existing?.status().running) {
    return existing;
  }

  const host = input.host ?? "127.0.0.1";
  let received = 0;
  let rejected = 0;
  let duplicates = 0;
  let lastError: string | undefined;

  const server = http.createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/mai/status") {
      jsonResponse(response, 200, handle.status());
      return;
    }
    if (request.method !== "POST" || request.url !== "/mai/envelope") {
      jsonResponse(response, 404, { ok: false, error: "not found" });
      return;
    }
    try {
      const raw = await readBody(request);
      const envelope = JSON.parse(raw) as SignedRemoteEnvelope;
      const receipt = await handleInboundEnvelope(input.root, envelope);
      if (receipt.status === "received") {
        received += 1;
      } else if (receipt.status === "duplicate") {
        duplicates += 1;
      } else {
        rejected += 1;
        lastError = receipt.error;
      }
      jsonResponse(response, receipt.ok ? 200 : 400, receipt);
    } catch (error) {
      rejected += 1;
      lastError = error instanceof Error ? error.message : String(error);
      jsonResponse(response, 400, { ok: false, status: "rejected", error: lastError });
    }
  });

  const handle: ReceiverHandle = {
    root: input.root,
    status() {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : input.port;
      return {
        running: server.listening,
        root: input.root,
        host,
        port,
        endpoint: port ? `http://${host}:${port}/mai/envelope` : undefined,
        received,
        rejected,
        duplicates,
        lastError,
      };
    },
    stop() {
      return new Promise((resolve, reject) => {
        if (!server.listening) {
          receivers.delete(input.root);
          resolve();
          return;
        }
        server.close((error) => {
          receivers.delete(input.root);
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
    },
  };

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(input.port ?? 0, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  receivers.set(input.root, handle);
  return handle;
}

export async function stopReceiver(root: string): Promise<ReceiverStatus> {
  const receiver = receivers.get(root);
  if (!receiver) {
    return { running: false, root, host: "127.0.0.1", received: 0, rejected: 0, duplicates: 0 };
  }
  const status = receiver.status();
  await receiver.stop();
  return { ...status, running: false };
}

export function receiverStatus(root: string): ReceiverStatus {
  const receiver = receivers.get(root);
  return receiver?.status() ?? { running: false, root, host: "127.0.0.1", received: 0, rejected: 0, duplicates: 0 };
}

export async function stopAllReceivers(): Promise<void> {
  await Promise.all([...receivers.values()].map((receiver) => receiver.stop()));
}
