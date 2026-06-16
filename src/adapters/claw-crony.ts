export class ClawCronyAdapter {
  async assertUnavailable(): Promise<never> {
    throw new Error("ClawCronyAdapter is a Phase 1 stub and must not call claw-crony.");
  }
}
