import { createHash, randomBytes } from "node:crypto";

/**
 * Build a fresh PKCE verifier/challenge pair. The verifier is a URL-safe base64
 * string of at least 43 characters (RFC 7636 §4.1). The challenge is the
 * SHA-256 of the verifier, again URL-safe base64.
 */
export function createPkcePair(): { verifier: string; challenge: string; method: "S256" } {
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge, method: "S256" };
}

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
