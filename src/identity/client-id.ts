import { createHash } from "node:crypto";

export function clientIdFromPublicKey(signingPublicKey: string): string {
  const digest = createHash("sha256").update(signingPublicKey).digest("base64url").slice(0, 22);
  return `mai_${digest}`;
}
