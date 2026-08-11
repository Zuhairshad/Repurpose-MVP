import type { ConnectedAccountId } from "@repurpose/contracts";

import type { JobHandler, JobRequest } from "../runtime/envelope";
import { retryAfterSecondsFromEnvelope } from "../runtime/retry";
import type { JobDependencies } from "./ports";
import { providerErrorEnvelope } from "./provider-errors";

/** Verify provider identity/credential health and persist only the coarse state. */
export function makeConnectionRefreshHandler(
  deps: Pick<JobDependencies, "accounts" | "providers" | "clock">,
): JobHandler<"connection.refresh"> {
  return async (request: JobRequest<"connection.refresh">) => {
    const accountId = request.payload.connectedAccountId as ConnectedAccountId;
    const account = await deps.accounts.get(accountId);
    if (!account || account.workspaceId !== request.workspaceId) {
      return { outcome: "succeeded" as const };
    }
    const provider = deps.providers[account.provider];
    const credential = await deps.accounts.getCredential(accountId);
    if (!provider || !credential || !deps.accounts.markVerification) {
      return {
        outcome: "failed" as const,
        error: { code: "not_implemented", message: "connection refresh is unavailable" },
      };
    }

    let result;
    try {
      result = await provider.verifyConnection(account, credential);
    } catch (error) {
      const envelope = providerErrorEnvelope(error, "provider verification failed");
      return envelope.retryable
        ? {
            outcome: "retry" as const,
            retryAfterSeconds: retryAfterSecondsFromEnvelope(envelope, 60),
            error: envelope,
          }
        : { outcome: "failed" as const, error: envelope };
    }
    if (result.ok) {
      await deps.accounts.markVerification({
        id: accountId,
        workspaceId: request.workspaceId,
        verifiedAt: deps.clock().toISOString(),
        needsReauth: false,
      });
      return { outcome: "succeeded" as const };
    }
    if (result.error.code === "connection_needs_reauth" || result.error.code === "unauthorized") {
      await deps.accounts.markVerification({
        id: accountId,
        workspaceId: request.workspaceId,
        verifiedAt: deps.clock().toISOString(),
        needsReauth: true,
      });
      return { outcome: "succeeded" as const };
    }
    if (result.error.retryable) {
      return {
        outcome: "retry" as const,
        retryAfterSeconds: retryAfterSecondsFromEnvelope(result.error, 60),
        error: { code: result.error.code, message: "provider verification is unavailable" },
      };
    }
    return {
      outcome: "failed" as const,
      error: { code: result.error.code, message: "provider verification failed" },
    };
  };
}
