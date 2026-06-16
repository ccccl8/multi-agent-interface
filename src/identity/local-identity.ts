import { createHash, randomBytes } from "node:crypto";
import { createId, nowIso } from "../core/ids.js";

export interface LocalIdentity {
  id: string;
  createdAt: string;
  publicKey: string;
}

export function createLocalIdentity(): LocalIdentity {
  const secret = randomBytes(32);
  return {
    id: createId("identity"),
    createdAt: nowIso(),
    publicKey: createHash("sha256").update(secret).digest("hex"),
  };
}
