import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assertPublishForMode,
  getPublishMode,
  type DestinationTarget,
  type PublishMode,
} from "./publish-mode";

const KEY = "publish_mode";
const MODES: ReadonlySet<PublishMode> = new Set(["disabled", "sandbox", "live"]);

/**
 * Read a runtime publish-mode override from `platform_flags`. Returns null
 * if no row is set or the row's value is not a known mode. Requires a
 * service-role client — the table has no policies for anon/authenticated.
 *
 * No caching — the caller (e.g. a single API request) is responsible for
 * calling this once per request scope. Do not add a global cache; a stale
 * cached "live" would defeat the kill switch.
 */
export async function readPublishModeOverride(
  service: SupabaseClient,
): Promise<PublishMode | null> {
  const { data, error } = await service
    .from("platform_flags")
    .select("value")
    .eq("key", KEY)
    .maybeSingle();
  if (error || !data) return null;
  const raw = data.value as unknown;
  const value = typeof raw === "string" ? raw : null;
  if (!value || !MODES.has(value as PublishMode)) return null;
  return value as PublishMode;
}

/**
 * Effective mode = platform_flags override ?? env-derived mode. Env-derived
 * mode already accounts for CI/preview downgrades (see publish-mode.ts).
 */
export async function getEffectivePublishMode(
  service: SupabaseClient,
  env: NodeJS.ProcessEnv = process.env,
): Promise<PublishMode> {
  const override = await readPublishModeOverride(service);
  return override ?? getPublishMode(env);
}

/**
 * Async cousin of assertCanPublish that consults the DB override. Workers
 * (Session B) should prefer this variant so the kill switch takes effect
 * without a redeploy.
 */
export async function assertCanPublishWithDb(
  target: DestinationTarget,
  service: SupabaseClient,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const mode = await getEffectivePublishMode(service, env);
  assertPublishForMode(target, mode, env);
}
