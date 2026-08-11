import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createPkcePair } from "./pkce";

test("verifier is at least 43 chars and url-safe (RFC 7636 §4.1)", () => {
  const { verifier } = createPkcePair();
  assert.ok(verifier.length >= 43);
  assert.match(verifier, /^[A-Za-z0-9\-_]+$/);
});

test("challenge is SHA-256(verifier) base64url and method is S256", () => {
  const { verifier, challenge, method } = createPkcePair();
  const expected = createHash("sha256")
    .update(verifier)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  assert.equal(challenge, expected);
  assert.equal(method, "S256");
});

test("two pairs are distinct", () => {
  const a = createPkcePair();
  const b = createPkcePair();
  assert.notEqual(a.verifier, b.verifier);
  assert.notEqual(a.challenge, b.challenge);
});
