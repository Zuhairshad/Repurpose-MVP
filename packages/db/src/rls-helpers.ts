import type { Role, WorkspaceId } from "@repurpose/contracts";

/**
 * Claims embedded in the Supabase user JWT after `POST /workspaces/switch`.
 * RLS policies read these via `auth.jwt() ->> 'workspace_id'` etc.
 */
export interface WorkspaceClaims {
  workspace_id: WorkspaceId;
  role: Role;
}
