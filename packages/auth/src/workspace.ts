import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role, UserId, WorkspaceId } from "@repurpose/contracts";

/**
 * Look up a user's role in a workspace using a service-role client.
 * Session A owns this canonical lookup; Sessions B and C consume it via the
 * higher-level identity + guard helpers.
 */
export async function getWorkspaceRole(
  service: SupabaseClient,
  userId: UserId,
  workspaceId: WorkspaceId,
): Promise<Role | null> {
  const { data, error } = await service
    .from("workspace_members")
    .select("role")
    .eq("user_id", userId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error || !data) return null;
  return data.role as Role;
}
