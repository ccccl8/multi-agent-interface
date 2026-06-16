export class LocalLiveTransport {
  async send(): Promise<never> {
    throw new Error("LocalLiveTransport is reserved for a later phase.");
  }
}
