import { AuthError, getSessionIdentity, requireIdentity } from "@repurpose/auth";
import { makeError, type ConnectedAccountId } from "@repurpose/contracts";
import type { ProviderCredentialRef } from "@repurpose/providers";
import type { VaultRef } from "@repurpose/token-vault";

import { withApi } from "@/lib/api/withApi";
import { serviceClient, userClientFromRequest } from "@/lib/supabase";
import { isSupportedProvider, providerFor } from "@/lib/providers";

export const dynamic = "force-dynamic";

interface RevokeResponse {
  revoked: boolean;
  accountId: ConnectedAccountId;
}

/**
 * POST /api/oauth/:provider/revoke
 * Body: { accountId: string }
 *
 * Calls the provider's revoke endpoint, deletes the vault ref, and marks the
 * `connected_accounts` row `revoked`. Idempotent — safe to call twice.
 */
export const POST = withApi<{ params: Promise<{ provider: string }> }, RevokeResponse>(
  async (req, _ctx, route) => {
    const { provider } = await route.params;
    if (!isSupportedProvider(provider)) {
      throw new AuthError(
        makeError("not_found", `unsupported provider: ${provider}`),
      );
    }

    const user = userClientFromRequest(req);
    if (!user) {
      throw new AuthError(
        makeError("unauthorized", "Sign in required", {
          userMessage: "Please sign in to revoke a connection.",
        }),
      );
    }

    const identity = requireIdentity(await getSessionIdentity(user));
    const body = (await req.json().catch(() => ({}))) as { accountId?: string };
    if (!body.accountId) {
      throw new AuthError(
        makeError("validation_failed", "accountId required"),
      );
    }

    const service = serviceClient();
    const { data, error } = await service
      .from("connected_accounts")
      .select("id, workspace_id, provider, external_id, handle, display_name, avatar_url, scopes, status, expires_at, needs_reauth, token_vault_ref, last_verified_at, created_at")
      .eq("id", body.accountId)
      .eq("workspace_id", identity.workspaceId)
      .eq("provider", provider)
      .maybeSingle();

    if (error || !data) {
      throw new AuthError(makeError("not_found", "connected account not found"));
    }

    const credential: ProviderCredentialRef = {
      vaultRef: data.token_vault_ref as VaultRef,
      externalId: data.external_id,
      handle: data.handle,
      displayName: data.display_name,
      avatarUrl: data.avatar_url,
      grantedScopes: data.scopes ?? [],
      expiresAt: data.expires_at,
    };

    const p = providerFor(provider);
    try {
      await p.revoke(credential);
    } catch {
      // Revoke is best-effort — mark row revoked even if the provider call
      // fails (token may already be invalid).
    }

    await service
      .from("connected_accounts")
      .update({ status: "revoked", needs_reauth: false })
      .eq("id", body.accountId)
      .eq("workspace_id", identity.workspaceId);

    return { revoked: true, accountId: body.accountId as ConnectedAccountId };
  },
);
