import type { RemoteEnvelopeRecord } from "../bridge/envelope.js";

export interface RemoteTransportResult {
  ok: boolean;
  status: "delivered" | "pending" | "failed";
  transport: string;
  remoteId?: string;
  error?: string;
}

export interface RemoteTransport {
  readonly name: string;
  send(envelope: RemoteEnvelopeRecord): Promise<RemoteTransportResult>;
}

export class PendingRemoteTransport implements RemoteTransport {
  readonly name: string;

  constructor(name: string) {
    this.name = name;
  }

  async send(_envelope: RemoteEnvelopeRecord): Promise<RemoteTransportResult> {
    return {
      ok: false,
      status: "pending",
      transport: this.name,
      error: `${this.name} is not enabled in Phase 4`,
    };
  }
}
