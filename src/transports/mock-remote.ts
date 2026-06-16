import type { RemoteEnvelopeRecord } from "../bridge/envelope.js";
import type { RemoteTransport, RemoteTransportResult } from "./remote-transport.js";

export class MockRemoteTransport implements RemoteTransport {
  readonly name = "mock-remote";
  readonly sent: RemoteEnvelopeRecord[] = [];

  constructor(private readonly mode: "success" | "failure" = "success") {}

  async send(envelope: RemoteEnvelopeRecord): Promise<RemoteTransportResult> {
    this.sent.push(envelope);
    if (this.mode === "failure") {
      return {
        ok: false,
        status: "failed",
        transport: this.name,
        error: "mock remote delivery failed",
      };
    }
    return {
      ok: true,
      status: "delivered",
      transport: this.name,
      remoteId: `mock:${envelope.id}`,
    };
  }
}
