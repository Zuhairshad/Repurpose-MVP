/**
 * Owner: Session B (agent/platform).
 *
 * This package hosts:
 *   - Meta Graph API client (Instagram + Facebook)
 *   - TikTok Content Posting API client
 *   - Provider adapters that map ContentPost -> provider-specific request
 *   - OAuth start/callback handlers behind @repurpose/token-vault
 *   - Webhook signature verification and dispatch
 *
 * Only official APIs. No scraping, no cookie automation, no user-password flows.
 */
import type { ProviderId, ProviderCapability } from "@repurpose/contracts";
import { PROVIDER_CAPABILITIES } from "@repurpose/contracts";

export * from "./core";
export * from "./mock";
export * from "./meta";
export * from "./tiktok";
export * from "./oauth";

export function capabilityFor(provider: ProviderId): ProviderCapability {
  return PROVIDER_CAPABILITIES[provider];
}

export const PROVIDERS_PACKAGE_MARKER = "session-b-owns-this" as const;
