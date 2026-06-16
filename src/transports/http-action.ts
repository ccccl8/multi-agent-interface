export class HttpActionTransport {
  async call(): Promise<never> {
    throw new Error("HttpActionTransport is a Phase 1 stub and must not perform HTTP calls.");
  }
}
