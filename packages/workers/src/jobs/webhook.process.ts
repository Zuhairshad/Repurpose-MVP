import type { JobHandler, JobRequest } from "../runtime/envelope";
import type { WebhookDeliveryStore, WebhookTarget } from "../runtime/webhook-deliveries";

/**
 * Process a normalized webhook target after raw bytes have been verified and
 * discarded by the HTTP route. Completion and follow-up enqueue share one
 * durable transaction so a retry cannot lose or duplicate downstream work.
 */
export function makeWebhookProcessHandler(
  store: WebhookDeliveryStore,
): JobHandler<"webhook.process"> {
  return async (request: JobRequest<"webhook.process">) => {
    const delivery = await store.get(request.payload.deliveryId);
    if (!delivery) {
      return {
        outcome: "failed" as const,
        error: { code: "not_found", message: "verified webhook delivery not found" },
      };
    }
    if (
      delivery.provider !== request.payload.provider ||
      delivery.signatureOk !== true
    ) {
      return {
        outcome: "failed" as const,
        error: { code: "validation_failed", message: "webhook delivery binding mismatch" },
      };
    }

    const target: WebhookTarget = {
      workspaceId: request.workspaceId,
      connectedAccountId: request.payload.connectedAccountId,
      eventKind: request.payload.eventKind,
    };
    const followUp = followUpFor(request);
    try {
      await store.completeAndEnqueue({
        deliveryId: delivery.id,
        provider: delivery.provider,
        target,
        followUp,
      });
      return { outcome: "succeeded" as const };
    } catch {
      return {
        outcome: "retry" as const,
        retryAfterSeconds: 30,
        error: {
          code: "webhook_completion_unavailable",
          message: "webhook completion is temporarily unavailable",
        },
      };
    }
  };
}

function followUpFor(request: JobRequest<"webhook.process">): {
  topic: "source.ingest" | "connection.refresh";
  payload: Readonly<Record<string, unknown>>;
  dedupeKey: string;
} {
  const base = `webhook-followup:${request.payload.deliveryId}:${request.payload.connectedAccountId}:${request.payload.eventKind}`;
  if (request.payload.eventKind === "connection.changed") {
    return {
      topic: "connection.refresh",
      payload: { connectedAccountId: request.payload.connectedAccountId },
      dedupeKey: base,
    };
  }
  return {
    // Source ingestion is also the safe fallback for provider publication
    // events when the webhook contains no internal PublicationId.
    topic: "source.ingest",
    payload: { connectedAccountId: request.payload.connectedAccountId, cursor: null },
    dedupeKey: base,
  };
}
