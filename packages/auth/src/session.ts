import type { SupabaseClient } from "@supabase/supabase-js";
import type { SessionIdentity, Role, UserId, WorkspaceId } from "@repurpose/contracts";

/**
 * Read the current session identity from a Supabase user client.
 * Expects the JWT to carry `workspace_id` and `role` custom claims — set by
 * POST /api/workspaces/switch when the user changes workspaces.
 */
export async function getSessionIdentity(
  supabase: SupabaseClient,
): Promise<SessionIdentity | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const claims = (data.user.app_metadata ?? {}) as {
    workspace_id?: string;
    role?: Role;
  };
  if (!claims.workspace_id || !claims.role) return null;

  return {
    userId: data.user.id as UserId,
    email: data.user.email ?? "",
    workspaceId: claims.workspace_id as WorkspaceId,
    role: claims.role,
  };
}
