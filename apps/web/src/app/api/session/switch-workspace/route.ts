import {
  getSessionIdentity,
  getWorkspaceRole,
  requireIdentity,
  AuthError,
} from "@repurpose/auth";
import { makeError, type WorkspaceId } from "@repurpose/contracts";
import { withApi } from "@/lib/api/withApi";
import { serviceClient, userClientFromRequest } from "@/lib/supabase";

export const dynamic = "force-dynamic";

interface SwitchBody {
  workspaceId?: string;
}

interface SwitchResult {
  workspaceId: WorkspaceId;
  role: "owner" | "admin" | "editor" | "viewer";
  refreshRequired: true;
}

export const POST = withApi<unknown, SwitchResult>(async (req) => {
  const user = userClientFromRequest(req);
  if (!user) {
    throw new AuthError(
      makeError("unauthorized", "Missing bearer token", {
        userMessage: "Please sign in to continue.",
      }),
    );
  }

  const identity = requireIdentity(await getSessionIdentity(user));

  const body = (await req.json().catch(() => null)) as SwitchBody | null;
  const workspaceId = body?.workspaceId?.trim();
  if (!workspaceId) {
    throw new AuthError(
      makeError("validation_failed", "workspaceId is required", {
        fields: { workspaceId: "required" },
      }),
    );
  }

  const service = serviceClient();
  const role = await getWorkspaceRole(
    service,
    identity.userId,
    workspaceId as WorkspaceId,
  );
  if (!role) {
    throw new AuthError(
      makeError("forbidden", "Not a member of workspace", {
        userMessage: "You are not a member of that workspace.",
      }),
    );
  }

  const { error } = await service.auth.admin.updateUserById(identity.userId, {
    app_metadata: { workspace_id: workspaceId, role },
  });
  if (error) {
    throw new AuthError(
      makeError("internal_error", `Failed to update session claims: ${error.message}`),
    );
  }

  return {
    workspaceId: workspaceId as WorkspaceId,
    role,
    refreshRequired: true,
  };
});
