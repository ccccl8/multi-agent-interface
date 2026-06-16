import { createHash } from "node:crypto";
import { nowIso } from "../core/ids.js";
import { JsonCollectionStore } from "../core/storage.js";
import type { MaiRecord } from "../core/types.js";

export interface ReplayNonceRecord extends MaiRecord {
  schema: "mai.replay_nonce.v1";
  scope: string;
  nonceHash: string;
  expiresAt?: string;
}

function nonceId(scope: string, nonce: string): string {
  return `replay_${createHash("sha256").update(`${scope}\n${nonce}`).digest("hex")}`;
}

export class ReplayGuard {
  private readonly nonces: JsonCollectionStore<ReplayNonceRecord>;

  constructor(root: string) {
    this.nonces = new JsonCollectionStore<ReplayNonceRecord>(root, "replay");
  }

  async remember(scope: string, nonce: string, expiresAt?: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const id = nonceId(scope, nonce);
    const existing = await this.nonces.get(id);
    if (existing) {
      return { ok: false, error: "replayed nonce" };
    }
    const now = nowIso();
    await this.nonces.put({
      schema: "mai.replay_nonce.v1",
      id,
      createdAt: now,
      updatedAt: now,
      scope,
      nonceHash: `sha256:${createHash("sha256").update(nonce).digest("hex")}`,
      expiresAt,
    });
    return { ok: true };
  }
}
