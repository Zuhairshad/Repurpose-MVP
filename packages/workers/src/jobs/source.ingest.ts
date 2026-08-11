import type { ConnectedAccountId } from "@repurpose/contracts";

import type { JobHandler, JobRequest } from "../runtime/envelope";
import { retryAfterSecondsFromEnvelope } from "../runtime/retry";
import type { JobDependencies } from "./ports";
import { providerErrorEnvelope } from "./provider-errors";

/**
 * Poll the provider's own-media list for a connected account, using the
 * cursor stored by the last successful run. We deliberately only fetch the
 * NEXT page here — the drainer re-enqueues if `nextCursor` is set, so a slow
 * account can't starve others in the same worker slot.
 *
 * Persistence, cursor advancement, and trigger fan-out cross one atomic repo
 * boundary. Production fails retryably until its service-role RPC is present.
 */
export function makeSourceIngestHandler(
  deps: JobDependencies & {
    readCursor(
      connectedAccountId: ConnectedAccountId,
    ): Promise<string | null>;
  },
): JobHandler<"source.ingest"> {
  return async (req: JobRequest<"source.ingest">) => {
    const connectedAccountId = req.payload.connectedAccountId as ConnectedAccountId;
    const account = await deps.accounts.get(connectedAccountId);
    if (!account) {
      return {
        outcome: "failed" as const,
        error: { code: "not_found", message: "connected account not found" },
      };
    }
    if (account.workspaceId !== req.workspaceId) {
      return {
        outcome: "failed" as const,
        error: { code: "not_found", message: "connected account not found" },
      };
    }
    if (account.status !== "active" || account.needsReauth) {
      return {
        outcome: "failed" as const,
        error: {
          code: "connection_needs_reauth",
          message: "connected account requires reauthorization",
        },
      };
    }
    const provider = deps.providers[account.provider];
    if (!provider) {
      return {
        outcome: "failed" as const,
        error: {
          code: "not_implemented",
          message: `no adapter for ${account.provider}`,
        },
      };
    }
    const credential = await deps.accounts.getCredential(connectedAccountId);
    if (!credential) {
      return {
        outcome: "failed" as const,
        error: {
          code: "connection_needs_reauth",
          message: "no credential",
        },
      };
    }

    const cursor = req.payload.cursor ?? (await deps.readCursor(connectedAccountId));

    let page;
    try {
      page = await provider.listSourceContent(credential, {
        workspaceId: req.workspaceId,
        cursor,
        limit: 25,
        since: null,
      });
    } catch (error) {
      const envelope = providerErrorEnvelope(error, "provider source ingest failed");
      return envelope.retryable
        ? {
            outcome: "retry" as const,
            retryAfterSeconds: retryAfterSecondsFromEnvelope(envelope, 60),
            error: envelope,
          }
        : { outcome: "failed" as const, error: envelope };
    }

    if (!deps.sources.ingestProviderPage) {
      return {
        outcome: "retry" as const,
        retryAfterSeconds: 60,
        error: {
          code: "not_implemented",
          message: "atomic provider source ingest is unavailable",
        },
      };
    }
    if (
      page.items.some(
        (item) =>
          item.workspaceId !== req.workspaceId ||
          item.origin.kind !== "provider" ||
          item.origin.provider !== account.provider ||
          item.origin.externalPostId.length === 0,
      )
    ) {
      return {
        outcome: "failed" as const,
        error: { code: "validation_failed", message: "provider source page binding mismatch" },
      };
    }
    if (page.items.some((item) => item.mediaKind !== "text" && item.primaryAssetId === null)) {
      return {
        outcome: "retry" as const,
        retryAfterSeconds: 60,
        error: {
          code: "not_implemented",
          message: "provider source media acquisition is unavailable",
        },
      };
    }
    try {
      await deps.sources.ingestProviderPage({
        account,
        items: page.items,
        nextCursor: page.nextCursor,
        checkpointAt: deps.clock().toISOString(),
      });
    } catch {
      return {
        outcome: "retry" as const,
        retryAfterSeconds: 60,
        error: {
          code: "internal_error",
          message: "atomic provider source ingest failed",
        },
      };
    }

    return { outcome: "succeeded" as const };
  };
}
