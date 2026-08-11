import type { ConnectedAccountId } from "@repurpose/contracts";

import type { JobHandler, JobRequest } from "../runtime/envelope";
import type { JobDependencies } from "./ports";

/**
 * Poll the provider's own-media list for a connected account, using the
 * cursor stored by the last successful run. We deliberately only fetch the
 * NEXT page here — the drainer re-enqueues if `nextCursor` is set, so a slow
 * account can't starve others in the same worker slot.
 *
 * Real ingest_cursors persistence + upserts arrive with the migration-0002
 * response (`b-migration-0002-oauth-webhooks-outbox.md`). Until then, the job
 * runs in "read-only" mode: it returns items in memory but never writes.
 */
export function makeSourceIngestHandler(
  deps: JobDependencies & {
    readCursor(
      connectedAccountId: ConnectedAccountId,
    ): Promise<string | null>;
    writeCursor(input: {
      connectedAccountId: ConnectedAccountId;
      cursor: string | null;
    }): Promise<void>;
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

    const page = await provider.listSourceContent(credential, {
      workspaceId: req.workspaceId,
      cursor,
      limit: 25,
      since: null,
    });

    await deps.writeCursor({
      connectedAccountId,
      cursor: page.nextCursor,
    });

    return { outcome: "succeeded" as const };
  };
}
