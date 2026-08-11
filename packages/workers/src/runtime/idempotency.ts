import { createHash } from "node:crypto";

/**
 * Idempotency key for a single publication attempt. The tuple must be
 * complete: re-encoding the same source with a different template must produce
 * a distinct key, and vice versa. Every publish attempt inserts into
 * `publication_attempts(idempotency_key UNIQUE)` — collision = duplicate work
 * detected, insert-conflict = safe skip.
 */
export interface IdempotencyInput {
  sourceContentId: string;
  workflowId: string;
  destinationAccountId: string;
  variantHash: string;
  intent: "publish" | "reconcile" | "retry";
}

export function idempotencyKey(input: IdempotencyInput): string {
  const canonical = [
    input.sourceContentId,
    input.workflowId,
    input.destinationAccountId,
    input.variantHash,
    input.intent,
  ].join("|");
  return createHash("sha256").update(canonical).digest("hex");
}

/** Stable hash of a media recipe — inputs must include recipe version. */
export function recipeHash(parts: {
  recipeVersion: string;
  inputHash: string;
  paramsJson: string;
}): string {
  return createHash("sha256")
    .update(`${parts.recipeVersion}|${parts.inputHash}|${parts.paramsJson}`)
    .digest("hex");
}
