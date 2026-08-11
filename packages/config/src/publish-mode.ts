import type { ProviderId } from "@repurpose/contracts";
import { makeError } from "@repurpose/contracts";
import { loadEnv } from "./env";

export type PublishMode = "disabled" | "sandbox" | "live";

export interface DestinationTarget {
  provider: ProviderId;
  handle: string;
}

export function getPublishMode(env: NodeJS.ProcessEnv = process.env): PublishMode {
  const parsed = loadEnv(env);
  // In CI or when clearly non-production, force disabled to prevent accidental publishing.
  const isCI = Boolean(parsed.CI);
  const isPreview = parsed.VERCEL_ENV === "preview";
  if (isCI) return "disabled";
  if (isPreview && parsed.PUBLISH_MODE === "live") return "sandbox";
  return parsed.PUBLISH_MODE;
}

function parseAllowlist(raw: string): ReadonlyArray<DestinationTarget> {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [providerRaw, handleRaw] = entry.split(":");
      if (!providerRaw || !handleRaw) return null;
      return { provider: providerRaw as ProviderId, handle: handleRaw };
    })
    .filter((v): v is DestinationTarget => v !== null);
}

export function getSandboxAllowlist(
  env: NodeJS.ProcessEnv = process.env,
): ReadonlyArray<DestinationTarget> {
  return parseAllowlist(loadEnv(env).SANDBOX_ALLOWLIST_HANDLES);
}

export class PublishBlockedError extends Error {
  readonly code = "publish_blocked" as const;
  constructor(
    public readonly envelope: ReturnType<typeof makeError>,
  ) {
    super(envelope.message);
    this.name = "PublishBlockedError";
  }
}

/**
 * Given a resolved mode, throw PublishBlockedError if the target is not
 * permitted. Extracted from assertCanPublish so the DB-override path
 * (assertCanPublishWithDb) can reuse the same allowlist check.
 */
export function assertPublishForMode(
  target: DestinationTarget,
  mode: PublishMode,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (mode === "disabled") {
    throw new PublishBlockedError(
      makeError(
        "publish_disabled",
        `Publishing is disabled (mode=${mode}); refused to send to ${target.provider}:${target.handle}`,
        {
          userMessage: "Publishing is disabled in this environment.",
        },
      ),
    );
  }
  if (mode === "sandbox") {
    const allowed = getSandboxAllowlist(env).some(
      (t) => t.provider === target.provider && t.handle === target.handle,
    );
    if (!allowed) {
      throw new PublishBlockedError(
        makeError(
          "publish_not_allowlisted",
          `Sandbox mode: ${target.provider}:${target.handle} is not in SANDBOX_ALLOWLIST_HANDLES`,
          {
            userMessage: "This account is not in the sandbox allowlist.",
          },
        ),
      );
    }
  }
}

export function assertCanPublish(
  target: DestinationTarget,
  env: NodeJS.ProcessEnv = process.env,
): void {
  assertPublishForMode(target, getPublishMode(env), env);
}
