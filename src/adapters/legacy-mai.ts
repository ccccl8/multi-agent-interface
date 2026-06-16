export class LegacyMaiAdapter {
  async assertUnavailable(): Promise<never> {
    throw new Error("LegacyMaiAdapter is a Phase 1 stub and must not read old MAI records.");
  }
}
