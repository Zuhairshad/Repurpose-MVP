import {
  AuthError,
  getSessionIdentity,
  requireIdentity,
} from "@repurpose/auth";
import {
  makeAuditEvent,
  writeAuditEvent,
  type AuditAction,
} from "@repurpose/logging";
import { makeError } from "@repurpose/contracts";
import type { PublishMode } from "@repurpose/config";
import { withApi } from "@/lib/api/withApi";
import { serviceClient, userClientFromRequest } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const MODES: ReadonlySet<PublishMode> = new Set(["disabled", "sandbox", "live"]);

interface KillSwitchBody {
  publishMode?: string;
}

interface KillSwitchResult {
  publishMode: PublishMode;
  updatedAt: string;
}

export const POST = withApi<unknown, KillSwitchResult>(async (req, ctx) => {
  const user = userClientFromRequest(req);
  if (!user) {
    throw new AuthError(
      makeError("unauthorized", "Missing bearer token", {
        userMessage: "Please sign in to continue.",
      }),
    );
  }
  const identity = requireIdentity(await getSessionIdentity(user));

  const service = serviceClient();
  const admin = await service
    .from("users")
    .select("is_platform_admin")
    .eq("id", identity.userId)
    .maybeSingle();
  if (admin.error || !admin.data?.is_platform_admin) {
    throw new AuthError(
      makeError("forbidden", "Platform admin required", {
        userMessage: "Only platform administrators can flip the kill switch.",
      }),
    );
  }

  const body = (await req.json().catch(() => null)) as KillSwitchBody | null;
  const requested = body?.publishMode?.trim();
  if (!requested || !MODES.has(requested as PublishMode)) {
    throw new AuthError(
      makeError("validation_failed", "publishMode must be disabled|sandbox|live", {
        fields: { publishMode: "invalid" },
      }),
    );
  }
  const mode = requested as PublishMode;

  const updatedAt = new Date().toISOString();
  const upsert = await service.from("platform_flags").upsert(
    {
      key: "publish_mode",
      value: mode,
      updated_by: identity.userId,
      updated_at: updatedAt,
    },
    { onConflict: "key" },
  );
  if (upsert.error) {
    throw new AuthError(
      makeError("internal_error", `platform_flags upsert failed: ${upsert.error.message}`),
    );
  }

  const action: AuditAction = "admin.publish_mode_changed";
  writeAuditEvent(
    service,
    makeAuditEvent({
      workspaceId: identity.workspaceId,
      actorUserId: identity.userId,
      action,
      target: "publish_mode",
      metadata: { publishMode: mode },
      occurredAt: updatedAt,
    }),
  ).catch((err) => ctx.logger.error("audit.write.failed", { err: String(err) }));

  return { publishMode: mode, updatedAt };
});
