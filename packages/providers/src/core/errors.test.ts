import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HostnameNotAllowedError,
  PrivateAddressBlockedError,
  ResponseTooLargeError,
  TooManyRedirectsError,
  HttpClientError,
} from "@repurpose/config";
import { normalizeProviderError, retryAfterSeconds } from "./errors";

test("401 -> connection_needs_reauth (non-retryable)", () => {
  const env = normalizeProviderError({ provider: "instagram", status: 401 });
  assert.equal(env.code, "connection_needs_reauth");
  assert.equal(env.retryable, false);
});

test("429 -> rate_limited (retryable) and surfaces Retry-After", () => {
  const env = normalizeProviderError({
    provider: "tiktok",
    status: 429,
    retryAfterSeconds: 30,
  });
  assert.equal(env.code, "rate_limited");
  assert.equal(env.retryable, true);
  assert.equal(env.fields?.retryAfterSeconds, "30");
});

test("5xx -> provider_error (retryable)", () => {
  const env = normalizeProviderError({ provider: "facebook", status: 503 });
  assert.equal(env.code, "provider_error");
  assert.equal(env.retryable, true);
});

test("4xx (non-mapped) -> validation_failed without retaining provider diagnostics", () => {
  const providerDiagnostic = "bad payload containing https://signed.example.test/?token=secret";
  const env = normalizeProviderError({
    provider: "instagram",
    status: 422,
    message: providerDiagnostic,
  });
  assert.equal(env.code, "validation_failed");
  assert.doesNotMatch(JSON.stringify(env), /signed\.example|token=secret/);
});

test("private address block causes provider_error non-retryable", () => {
  const env = normalizeProviderError({
    provider: "instagram",
    cause: new PrivateAddressBlockedError("10.0.0.1", "https://internal.local"),
  });
  assert.equal(env.code, "provider_error");
  assert.equal(env.retryable, false);
});

test("hostname not allowed is not retryable", () => {
  const env = normalizeProviderError({
    provider: "instagram",
    cause: new HostnameNotAllowedError("evil.example.com", "https://evil.example.com"),
  });
  assert.equal(env.code, "provider_error");
  assert.equal(env.retryable, false);
});

test("generic transport error is retryable", () => {
  const env = normalizeProviderError({
    provider: "instagram",
    cause: new HttpClientError("boom"),
  });
  assert.equal(env.code, "provider_error");
  assert.equal(env.retryable, true);
});

test("oversize response is not retryable", () => {
  const env = normalizeProviderError({
    provider: "instagram",
    cause: new ResponseTooLargeError(9_999, "https://api.local/x"),
  });
  assert.equal(env.code, "provider_error");
  assert.equal(env.retryable, false);
});

test("too-many-redirects is not retryable", () => {
  const env = normalizeProviderError({
    provider: "instagram",
    cause: new TooManyRedirectsError(4, "https://api.local/x"),
  });
  assert.equal(env.code, "provider_error");
  assert.equal(env.retryable, false);
});

test("retryAfterSeconds parses integer seconds", () => {
  assert.equal(retryAfterSeconds("30"), 30);
});

test("retryAfterSeconds parses HTTP-date", () => {
  const now = Date.now();
  const future = new Date(now + 45_000).toUTCString();
  const seconds = retryAfterSeconds(future);
  assert.ok(seconds !== undefined && seconds >= 30 && seconds <= 60);
});

test("retryAfterSeconds returns undefined on garbage", () => {
  assert.equal(retryAfterSeconds("nonsense"), undefined);
  assert.equal(retryAfterSeconds(null), undefined);
});
