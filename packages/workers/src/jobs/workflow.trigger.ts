import { makeError, type SourceContentId, type WorkflowId } from "@repurpose/contracts";

import type { JobHandler, JobRequest } from "../runtime/envelope";
import type { JobDependencies } from "./ports";
import { mediaRecipeRequestForDestination } from "../media/job-service";

/**
 * Fan a single source item out to every exact workflow destination. The
 * repository owns the database transaction so no publication can exist
 * without its matching dispatch outbox row.
 */
export function makeWorkflowTriggerHandler(
  deps: JobDependencies,
): JobHandler<"workflow.trigger"> {
  return async (req: JobRequest<"workflow.trigger">) => {
    const workflowId = req.payload.workflowId as WorkflowId;
    const sourceContentId = req.payload.sourceContentId as SourceContentId;
    const workflow = await deps.workflows.get(workflowId);
    if (!workflow || workflow.workspaceId !== req.workspaceId) {
      return failed("not_found", "workflow not found");
    }
    if (!workflow.enabled) {
      return failed("conflict", "workflow is not active");
    }
    if (workflow.destinations.length === 0) {
      return failed("validation_failed", "workflow has no destinations");
    }

    const source = await deps.sources.get(sourceContentId);
    if (!source || source.workspaceId !== req.workspaceId) {
      return failed("not_found", "source content not found");
    }

    const sourceAsset = source.primaryAssetId
      ? await deps.assets.get(source.primaryAssetId)
      : null;
    if (source.primaryAssetId && (!sourceAsset || sourceAsset.workspaceId !== req.workspaceId)) {
      return failed("not_found", "source media not found");
    }
    let mediaRecipeHashes: Readonly<Record<string, string>> = {};
    if (sourceAsset) {
      try {
        mediaRecipeHashes = Object.fromEntries(workflow.destinations.map((destination) => [
          destination.connectedAccountId,
          mediaRecipeRequestForDestination(sourceAsset, destination).recipeHash,
        ]));
      } catch {
        return failed("validation_failed", "source media is not supported by a destination");
      }
    }

    try {
      await deps.workflowTriggers.trigger({
        workspaceId: req.workspaceId,
        workflow,
        source,
        sourceAsset,
        mediaRecipeHashes,
        scheduledFor: deps.clock().toISOString(),
        idempotencyKey: req.idempotencyKey,
      });
      return { outcome: "succeeded" as const };
    } catch {
      return {
        outcome: "retry" as const,
        retryAfterSeconds: 30,
        error: makeError("internal_error", "workflow trigger transaction failed", {
          userMessage: "The workflow could not be queued safely. It will be retried.",
          retryable: true,
        }),
      };
    }
  };
}

function failed(
  code: "not_found" | "conflict" | "validation_failed",
  message: string,
) {
  return {
    outcome: "failed" as const,
    error: makeError(code, message),
  };
}
