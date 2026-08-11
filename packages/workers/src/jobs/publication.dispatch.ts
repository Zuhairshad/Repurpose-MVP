import type { PublicationId } from "@repurpose/contracts";
import { makeError, type ErrorEnvelope } from "@repurpose/contracts";
import { PublishBlockedError } from "@repurpose/config";

import type { JobHandler, JobRequest } from "../runtime/envelope";
import { publicationMachine } from "../runtime/state-machine";
import { idempotencyKey } from "../runtime/idempotency";
import { retryAfterSecondsFromEnvelope } from "../runtime/retry";
import type { JobDependencies } from "./ports";

/**
 * Dispatches a Publication: loads workflow + connected account, resolves the
 * credential, signs an HTTPS asset URL, calls the provider's initialize +
 * publish flow, and records the attempt.
 *
 * PUBLISH_MODE gating is enforced centrally here via `deps.publishGate`
 * before any provider I/O; provider adapters keep their internal gate as
 * defense in depth.
 */
export function makePublicationDispatchHandler(
  deps: JobDependencies,
): JobHandler<"publication.dispatch"> {
  return async (
    req: JobRequest<"publication.dispatch">,
  ) => {
    const publicationId = req.payload.publicationId as PublicationId;
    const pub = await deps.publications.get(publicationId);
    if (!pub) return fail("not_found", `publication ${publicationId} not found`);
    if (pub.workspaceId !== req.workspaceId) {
      return fail("not_found", `publication ${publicationId} not found`);
    }

    if (pub.state === "published" || pub.state === "failed" || pub.state === "cancelled") {
      return { outcome: "succeeded" as const };
    }

    const wf = await deps.workflows.get(pub.workflowId);
    if (!wf) return fail("not_found", `workflow ${pub.workflowId} not found`);
    if (wf.workspaceId !== pub.workspaceId) {
      return fail("not_found", `workflow ${pub.workflowId} not found`);
    }

    const destination = wf.destinations.find(
      (d) => d.connectedAccountId === pub.connectedAccountId,
    );
    if (!destination) {
      return fail("invalid_input", "no destination for connected account");
    }

    const account = await deps.accounts.get(pub.connectedAccountId);
    if (!account) return fail("not_found", "connected account not found");
    if (account.workspaceId !== pub.workspaceId) {
      return fail("not_found", "connected account not found");
    }
    if (account.provider !== destination.provider) {
      return fail("invalid_input", "destination provider does not match connected account");
    }
    if (account.status !== "active" || account.needsReauth) {
      return fail("connection_needs_reauth", "connected account requires reauthorization");
    }

    const provider = deps.providers[destination.provider];
    if (!provider) return fail("not_implemented", `no adapter for ${destination.provider}`);

    const credential = await deps.accounts.getCredential(pub.connectedAccountId);
    if (!credential) return fail("connection_needs_reauth", "no credential for account");

    const source = await deps.sources.get(pub.sourceContentId);
    if (!source) return fail("not_found", `source ${pub.sourceContentId} not found`);
    if (source.workspaceId !== pub.workspaceId) {
      return fail("not_found", `source ${pub.sourceContentId} not found`);
    }

    let publicationMediaAssetId = null;
    try {
      publicationMediaAssetId = await deps.publications.getMediaAssetId?.(pub.id) ?? null;
    } catch {
      return persistenceUnavailable();
    }
    const selectedAssetId = publicationMediaAssetId ?? source.primaryAssetId;
    const primaryAsset = selectedAssetId
      ? await deps.assets.get(selectedAssetId)
      : null;
    if (selectedAssetId && !primaryAsset) {
      return fail("not_found", "source asset not found");
    }
    if (primaryAsset && primaryAsset.workspaceId !== pub.workspaceId) {
      return fail("not_found", "source asset not found");
    }

    // Verify durable container storage before claiming an attempt or touching
    // a provider. Migration 0006 adds this column; until then production fails
    // closed and the outbox remains retryable.
    let containerId: string | null;
    try {
      containerId = await deps.publications.getContainerId(pub.id);
    } catch {
      return persistenceUnavailable();
    }
    if (containerId && pub.state === "processing") {
      // A prior publish call may have succeeded before its response was lost.
      // Never call publish twice for a processing container; the reconcile job
      // performs status-only recovery.
      return { outcome: "succeeded" as const };
    }

    if (deps.publishGate) {
      try {
        await deps.publishGate({
          provider: destination.provider,
          handle: account.handle,
        });
      } catch (err) {
        if (err instanceof PublishBlockedError) {
          return { outcome: "failed" as const, error: err.envelope };
        }
        throw err;
      }
    }

    let assetUrl: string | null = null;
    if (primaryAsset) {
      const signed = await deps.signer.signAssetUrl({
        workspaceId: pub.workspaceId,
        storageKey: primaryAsset.storageKey,
        ttlSeconds: 60 * 15,
      });
      assetUrl = signed.url;
    }

    const idem = idempotencyKey({
      sourceContentId: pub.sourceContentId,
      workflowId: pub.workflowId,
      destinationAccountId: pub.connectedAccountId,
      variantHash: `${primaryAsset?.checksum ?? "none"}:attempt:${req.attempt}`,
      intent: "publish",
    });
    const claimed = await deps.attempts.claim({
      workspaceId: pub.workspaceId,
      publicationId: pub.id,
      attemptNo: req.attempt + 1,
      idempotencyKey: idem,
      startedAt: deps.clock().toISOString(),
    });
    if (!claimed) {
      // Another worker already owns this attempt — safe skip.
      return { outcome: "succeeded" as const };
    }

    try {
      // Reuse an existing container if a prior attempt got that far.
      if (!containerId) {
        // Move pending -> uploading (or processing when no upload needed).
        if (publicationMachine.canTransition(pub.state, "uploading")) {
          await deps.publications.updateState({
            id: pub.id,
            expected: pub.state,
            next: "uploading",
          });
        }
        const init = await provider.initializePublication({
          workspaceId: pub.workspaceId,
          credential,
          source,
          primaryAsset,
          assetUrl,
          destination: destination.settings,
          idempotencyKey: idem,
          caption: source.caption ?? null,
        });
        containerId = init.containerId;
        await deps.publications.setContainerId({ id: pub.id, containerId });
      }

      // Transition to processing before publish.
      const before = await deps.publications.get(pub.id);
      if (before && publicationMachine.canTransition(before.state, "processing")) {
        await deps.publications.updateState({
          id: pub.id,
          expected: before.state,
          next: "processing",
        });
      }

      const result = await provider.publish({
        workspaceId: pub.workspaceId,
        credential,
        containerId,
        destination: destination.settings,
        idempotencyKey: idem,
        caption: source.caption ?? null,
      });

      if (result.state === "published") {
        await deps.publications.updateState({
          id: pub.id,
          expected: "processing",
          next: "published",
          providerPostId: result.providerPostId,
          publishedAt: deps.clock().toISOString(),
          incrementAttempts: true,
        });
        await deps.attempts.markOutcome({
          idempotencyKey: idem,
          finishedAt: deps.clock().toISOString(),
          outcome: "succeeded",
        });
        return { outcome: "succeeded" as const };
      }

      // Still processing on the provider — reconcile job will finalize.
      await deps.attempts.markOutcome({
        idempotencyKey: idem,
        finishedAt: deps.clock().toISOString(),
        outcome: "retry",
      });
      return { outcome: "retry" as const, retryAfterSeconds: 30 };
    } catch (err) {
      const envelope = toEnvelope(err);
      const retriable = isRetriable(envelope);
      if (!retriable) {
        const current = await deps.publications.get(pub.id);
        const expected = current?.state ?? pub.state;
        await deps.publications.updateState({
          id: pub.id,
          expected,
          next: "failed",
          lastError: envelope,
          incrementAttempts: true,
        });
      }
      await deps.attempts.markOutcome({
        idempotencyKey: idem,
        finishedAt: deps.clock().toISOString(),
        outcome: retriable ? "retry" : "failed",
        error: envelope,
      });
      return retriable
        ? {
            outcome: "retry" as const,
            retryAfterSeconds: retryAfterSecondsFromEnvelope(envelope, 60),
            error: envelope,
          }
        : { outcome: "failed" as const, error: envelope };
    }
  };
}

function persistenceUnavailable() {
  return {
    outcome: "retry" as const,
    retryAfterSeconds: 60,
    error: makeError("internal_error", "publication persistence is unavailable", {
      userMessage: "Publishing is temporarily unavailable. It will be retried.",
      retryable: true,
    }),
  };
}

function fail(
  code:
    | "not_found"
    | "invalid_input"
    | "not_implemented"
    | "connection_needs_reauth",
  message: string,
) {
  const contractCode =
    code === "invalid_input" ? "validation_failed" : code;
  return {
    outcome: "failed" as const,
    error: { code: contractCode, message },
  };
}

function toEnvelope(error: unknown): ErrorEnvelope {
  const envelope = (error as Error & { envelope?: ErrorEnvelope })?.envelope;
  return envelope?.code
    ? envelope
    : makeError("internal_error", "worker dependency failed", {
        userMessage: "Publishing is temporarily unavailable. It will be retried.",
        retryable: true,
      });
}

function isRetriable(env: ErrorEnvelope): boolean {
  return env.retryable === true || env.code === "rate_limited";
}
