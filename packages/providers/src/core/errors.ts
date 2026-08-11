import { makeError, type ErrorEnvelope, type ProviderId } from "@repurpose/contracts";
import {
  HttpClientError,
  HostnameNotAllowedError,
  PrivateAddressBlockedError,
  ResponseTooLargeError,
  TooManyRedirectsError,
} from "@repurpose/config";

export interface ProviderErrorInput {
  provider: ProviderId;
  status?: number;
  retryAfterSeconds?: number;
  providerCode?: string;
  /** Untrusted provider diagnostic; accepted for classification but never surfaced verbatim. */
  message?: string;
  cause?: unknown;
}

/**
 * Map provider-side or transport-side failure into the shared ErrorEnvelope.
 * Providers throw whatever they want; adapters funnel everything through here
 * so upstream code can switch on ErrorCode alone.
 */
export function normalizeProviderError(input: ProviderErrorInput): ErrorEnvelope {
  const { provider, status, retryAfterSeconds, providerCode, cause } = input;
  const providerHint = providerCode ?? null;

  if (cause instanceof HostnameNotAllowedError) {
    return makeError("provider_error", `hostname blocked for ${provider}`, {
      userMessage: "Blocked an unexpected provider hostname. Please contact support.",
      retryable: false,
      providerHint,
    });
  }
  if (cause instanceof PrivateAddressBlockedError) {
    return makeError("provider_error", `private address blocked for ${provider}`, {
      userMessage: "Blocked a private-network destination. Please contact support.",
      retryable: false,
      providerHint,
    });
  }
  if (cause instanceof ResponseTooLargeError) {
    return makeError("provider_error", `${provider} response too large`, {
      userMessage: "The provider returned more data than we can handle.",
      retryable: false,
      providerHint,
    });
  }
  if (cause instanceof TooManyRedirectsError) {
    return makeError("provider_error", `${provider} redirect chain too long`, {
      userMessage: "The provider redirected too many times.",
      retryable: false,
      providerHint,
    });
  }
  if (cause instanceof HttpClientError) {
    return makeError("provider_error", `${provider} transport error`, {
      userMessage: "We could not reach the social provider. Please try again.",
      retryable: true,
      providerHint,
    });
  }

  if (status === 401) {
    return makeError("connection_needs_reauth", `${provider} rejected credential`, {
      userMessage: "Please reconnect this account.",
      retryable: false,
      providerHint,
    });
  }
  if (status === 403) {
    return makeError("forbidden", `${provider} refused the action`, {
      userMessage: "This account does not have permission for that action.",
      retryable: false,
      providerHint,
    });
  }
  if (status === 404) {
    return makeError("not_found", `${provider} resource missing`, {
      userMessage: "The item you referenced no longer exists on the provider.",
      retryable: false,
      providerHint,
    });
  }
  if (status === 409) {
    return makeError("conflict", `${provider} conflict`, {
      userMessage: "This action conflicts with the current state on the provider.",
      retryable: false,
      providerHint,
    });
  }
  if (status === 429) {
    return makeError("rate_limited", `${provider} rate limited`, {
      userMessage: "Rate-limited by the provider. We'll retry automatically.",
      retryable: true,
      providerHint,
      fields: retryAfterSeconds ? { retryAfterSeconds: String(retryAfterSeconds) } : undefined,
    });
  }
  if (status !== undefined && status >= 500) {
    return makeError("provider_error", `${provider} server error (${status})`, {
      userMessage: "The provider had an internal error. We'll retry automatically.",
      retryable: true,
      providerHint,
    });
  }
  if (status !== undefined && status >= 400) {
    return makeError("validation_failed", `${provider} rejected request`, {
      userMessage: "The provider rejected the request as invalid.",
      retryable: false,
      providerHint,
    });
  }

  return makeError("provider_error", `${provider} unknown error`, {
    userMessage: "Something went wrong talking to the provider.",
    retryable: true,
    providerHint,
  });
}

/** Extract the Retry-After header seconds, if present and parseable. */
export function retryAfterSeconds(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const asInt = Number.parseInt(headerValue, 10);
  if (Number.isFinite(asInt) && asInt >= 0) return asInt;
  const asDate = Date.parse(headerValue);
  if (Number.isFinite(asDate)) {
    const delta = Math.max(0, Math.floor((asDate - Date.now()) / 1000));
    return delta;
  }
  return undefined;
}
