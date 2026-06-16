import type { RemoteEnvelopeRecord } from "../bridge/envelope.js";
import type { RemoteTransport, RemoteTransportResult } from "./remote-transport.js";

export interface HttpRemoteTransportOptions {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class HttpRemoteTransport implements RemoteTransport {
  readonly name = "http-remote";
  private readonly endpoint?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: HttpRemoteTransportOptions) {
    this.endpoint = options.endpoint;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5_000;
  }

  async send(envelope: RemoteEnvelopeRecord): Promise<RemoteTransportResult> {
    if (!this.endpoint) {
      return {
        ok: false,
        status: "pending",
        transport: this.name,
        error: "remote endpoint is not configured",
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(envelope),
        signal: controller.signal,
      });
      const text = await response.text();
      let receipt: { ok?: boolean; envelopeId?: string; error?: string } = {};
      if (text.trim()) {
        try {
          receipt = JSON.parse(text) as typeof receipt;
        } catch {
          return {
            ok: false,
            status: "failed",
            transport: this.name,
            error: `receiver returned invalid JSON with HTTP ${response.status}`,
          };
        }
      }
      if (!response.ok || receipt.ok === false) {
        return {
          ok: false,
          status: "failed",
          transport: this.name,
          remoteId: receipt.envelopeId,
          error: receipt.error ?? `receiver returned HTTP ${response.status}`,
        };
      }
      return {
        ok: true,
        status: "delivered",
        transport: this.name,
        remoteId: receipt.envelopeId,
      };
    } catch (error) {
      return {
        ok: false,
        status: "failed",
        transport: this.name,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
