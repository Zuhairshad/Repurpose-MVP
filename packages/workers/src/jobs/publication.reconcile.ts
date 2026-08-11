import { makeError, type PublicationId } from "@repurpose/contracts";

import type { JobHandler, JobRequest } from "../runtime/envelope";
import { retryAfterSecondsFromEnvelope } from "../runtime/retry";
import { publicationMachine } from "../runtime/state-machine";
import type { JobDependencies } from "./ports";
import { providerErrorEnvelope } from "./provider-errors";

/**
 * For publications sitting in `processing` or `scheduled`, ask the provider
 * for the current status and finalize (or leave for another pass). Guarantees
 * "no double post" by never re-calling publish here — status polling only.
 */
export function makePublicationReconcileHandler(
  deps: JobDependencies,
): JobHandler<"publication.reconcile"> {
  return async (
    req: JobRequest<"publication.reconcile">,
  ) => {
    const publicationId = req.payload.publicationId as PublicationId;
    const pub = await deps.publications.get(publicationId);
    if (!pub) return { outcome: "succeeded" as const };
    if (pub.workspaceId !== req.workspaceId) {
      return { outcome: "succeeded" as const };
    }
    if (
      pub.state !== "processing" &&
      pub.state !== "scheduled" &&
      pub.state !== "uploading"
    ) {
      return { outcome: "succeeded" as const };
    }

    const containerId = await deps.publications.getContainerId(pub.id);
    if (!containerId) return { outcome: "succeeded" as const };

    const wf = await deps.workflows.get(pub.workflowId);
    if (!wf || wf.workspaceId !== pub.workspaceId) return { outcome: "succeeded" as const };
    const destination = wf.destinations.find(
      (d) => d.connectedAccountId === pub.connectedAccountId,
    );
    if (!destination) return { outcome: "succeeded" as const };

    const account = await deps.accounts.get(pub.connectedAccountId);
    if (
      !account ||
      account.workspaceId !== pub.workspaceId ||
      account.provider !== destination.provider
    ) {
      return { outcome: "succeeded" as const };
    }
    if (account.status !== "active" || account.needsReauth) {
      if (publicationMachine.canTransition(pub.state, "failed")) {
        await deps.publications.updateState({
          id: pub.id,
          expected: pub.state,
          next: "failed",
          lastError: makeError(
            "connection_needs_reauth",
            "connected account requires reauthorization",
          ),
        });
      }
      return { outcome: "succeeded" as const };
    }

    const provider = deps.providers[destination.provider];
    if (!provider) return { outcome: "succeeded" as const };

    const credential = await deps.accounts.getCredential(pub.connectedAccountId);
    if (!credential) return { outcome: "succeeded" as const };

    let status;
    try {
      status = await provider.getPublicationStatus(credential, containerId);
    } catch (error) {
      status = {
        providerPostId: null,
        state: "failed" as const,
        error: providerErrorEnvelope(error, "provider status reconciliation failed"),
      };
    }

    if (status.state === "published") {
      if (publicationMachine.canTransition(pub.state, "published")) {
        await deps.publications.updateState({
          id: pub.id,
          expected: pub.state,
          next: "published",
          providerPostId: status.providerPostId,
          publishedAt: deps.clock().toISOString(),
        });
      }
      return { outcome: "succeeded" as const };
    }

    if (status.state === "failed") {
      if (status.error?.retryable) {
        return {
          outcome: "retry" as const,
          retryAfterSeconds: retryAfterSecondsFromEnvelope(status.error, 60),
          error: status.error,
        };
      }
      if (publicationMachine.canTransition(pub.state, "failed")) {
        await deps.publications.updateState({
          id: pub.id,
          expected: pub.state,
          next: "failed",
          lastError: status.error,
        });
      }
      return { outcome: "succeeded" as const };
    }

    return { outcome: "retry" as const, retryAfterSeconds: 60 };
  };
}
