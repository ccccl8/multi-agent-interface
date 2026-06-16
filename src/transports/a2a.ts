export class A2aTransport {
  async send(): Promise<never> {
    throw new Error("A2aTransport is a Phase 1 stub and must not perform network calls.");
  }
}
