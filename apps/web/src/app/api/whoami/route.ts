import { getSessionIdentity, requireIdentity, AuthError } from "@repurpose/auth";
import {
  makeError,
  type WhoAmIResponse,
  type Workspace,
  type WorkspaceId,
} from "@repurpose/contracts";
import { withApi } from "@/lib/api/withApi";
import { serviceClient, userClientFromRequest } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export const GET = withApi<unknown, WhoAmIResponse>(async (req) => {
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
  const { data, error } = await service
    .from("workspaces")
    .select("id, name, slug, created_at")
    .eq("id", identity.workspaceId)
    .maybeSingle();

  if (error || !data) {
    throw new AuthError(
      makeError("not_found", "Workspace not found for session identity"),
    );
  }

  const workspace: Workspace = {
    id: data.id as WorkspaceId,
    name: data.name,
    slug: data.slug,
    createdAt: data.created_at,
  };

  return { identity, workspace };
});
