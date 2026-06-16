export class HubRelayTransport {
  async relay(): Promise<never> {
    throw new Error("HubRelayTransport is a future fallback stub and must not relay messages in Phase 1.");
  }
}
