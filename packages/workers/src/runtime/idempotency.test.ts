import { test } from "node:test";
import assert from "node:assert/strict";
import { idempotencyKey, recipeHash } from "./idempotency";

const base = {
  sourceContentId: "src-1",
  workflowId: "wf-1",
  destinationAccountId: "acc-1",
  variantHash: "v1",
  intent: "publish" as const,
};

test("same tuple yields same key", () => {
  assert.equal(idempotencyKey(base), idempotencyKey(base));
});

test("different variant yields different key", () => {
  const a = idempotencyKey(base);
  const b = idempotencyKey({ ...base, variantHash: "v2" });
  assert.notEqual(a, b);
});

test("different intent yields different key", () => {
  const a = idempotencyKey(base);
  const b = idempotencyKey({ ...base, intent: "retry" });
  assert.notEqual(a, b);
});

test("keys look like sha256 hex", () => {
  assert.match(idempotencyKey(base), /^[a-f0-9]{64}$/);
});

test("recipeHash changes with recipeVersion", () => {
  const a = recipeHash({ recipeVersion: "1", inputHash: "x", paramsJson: "{}" });
  const b = recipeHash({ recipeVersion: "2", inputHash: "x", paramsJson: "{}" });
  assert.notEqual(a, b);
});
