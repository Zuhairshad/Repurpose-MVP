import { makeError, type PublicationId } from "@repurpose/contracts";

import { MediaTransformNotImplementedError } from "../media/recipes";
import type { JobHandler } from "../runtime/envelope";
import type { JobDependencies } from "./ports";

export function makeMediaTransformHandler(deps: JobDependencies): JobHandler<"media.transform"> {
  return async (req) => {
    if (!deps.mediaTransforms) return retryUnavailable();
    const publicationId = req.payload.publicationId as PublicationId;
    const publication = await deps.publications.get(publicationId);
    if (!publication || publication.workspaceId !== req.workspaceId) {
      return failed("not_found", "publication not found");
    }
    if (publication.state === "published" || publication.state === "cancelled" || publication.state === "failed") {
      return { outcome: "succeeded" };
    }
    if (publication.state !== "pending") {
      return failed("conflict", "publication is no longer awaiting media transformation");
    }

    const workflow = await deps.workflows.get(publication.workflowId);
    if (!workflow || workflow.workspaceId !== req.workspaceId) {
      return failed("not_found", "workflow not found");
    }
    const destination = workflow.destinations.find(
      (candidate) => candidate.connectedAccountId === publication.connectedAccountId,
    );
    if (!destination) return failed("validation_failed", "workflow destination not found");
    const account = await deps.accounts.get(publication.connectedAccountId);
    if (!account || account.workspaceId !== req.workspaceId || account.provider !== destination.provider) {
      return failed("not_found", "connected account not found");
    }
    if (account.status !== "active" || account.needsReauth) {
      return failed("conflict", "connected account requires reauthorization");
    }
    const source = await deps.sources.get(publication.sourceContentId);
    if (!source || source.workspaceId !== req.workspaceId || !source.primaryAssetId) {
      return failed("not_found", "source media not found");
    }
    const sourceAsset = await deps.assets.get(source.primaryAssetId);
    if (!sourceAsset || sourceAsset.workspaceId !== req.workspaceId) {
      return failed("not_found", "source media not found");
    }

    try {
      const signed = await deps.signer.signAssetUrl({
        workspaceId: req.workspaceId,
        storageKey: sourceAsset.storageKey,
        ttlSeconds: 15 * 60,
      });
      const result = await deps.mediaTransforms.transformAndEnqueue({
        workspaceId: req.workspaceId,
        publication,
        source,
        sourceAsset,
        destination,
        sourceUrl: signed.url,
        expectedRecipeHash: req.payload.recipeHash,
        idempotencyKey: req.idempotencyKey,
      });
      if (result.asset.workspaceId !== req.workspaceId) {
        return failed("not_found", "transformed media not found");
      }
      return { outcome: "succeeded" };
    } catch (error) {
      if (error instanceof MediaTransformNotImplementedError) {
        return failed("not_implemented", "embedded third-party watermarks are not modified");
      }
      return retryUnavailable();
    }
  };
}

function retryUnavailable() {
  return {
    outcome: "retry" as const,
    retryAfterSeconds: 60,
    error: makeError("internal_error", "media transform is unavailable", {
      userMessage: "Media processing is temporarily unavailable. It will be retried.",
      retryable: true,
    }),
  };
}

function failed(code: "not_found" | "conflict" | "validation_failed" | "not_implemented", message: string) {
  return { outcome: "failed" as const, error: makeError(code, message) };
}
