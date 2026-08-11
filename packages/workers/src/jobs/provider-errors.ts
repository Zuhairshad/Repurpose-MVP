import { makeError, type ErrorEnvelope } from "@repurpose/contracts";

/** Preserve normalized provider errors without leaking arbitrary thrown text. */
export function providerErrorEnvelope(
  error: unknown,
  fallbackMessage: string,
): ErrorEnvelope {
  const envelope = (error as Error & { envelope?: ErrorEnvelope })?.envelope;
  return envelope?.code
    ? envelope
    : makeError("provider_error", fallbackMessage, {
        userMessage: "The provider is temporarily unavailable.",
        retryable: true,
      });
}
