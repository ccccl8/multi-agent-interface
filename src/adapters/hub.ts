export class HubAdapter {
  async assertUnavailable(): Promise<never> {
    throw new Error("HubAdapter is a Phase 1 stub and must not perform network calls.");
  }
}
