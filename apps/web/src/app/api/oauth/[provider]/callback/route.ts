import { NextResponse, type NextRequest } from "next/server";
import { AuthError, getSessionIdentity, requireIdentity } from "@repurpose/auth";
import { makeError, type ConnectedAccountId } from "@repurpose/contracts";

import { serviceClient, userClientFromRequest } from "@/lib/supabase";
import { isSupportedProvider, providerFor } from "@/lib/providers";

export const dynamic = "force-dynamic";

/**
 * GET /api/oauth/:provider/callback?code=...&state=...
 *
 * The provider redirects here after the user consents. We consume the state
 * (single-use), exchange the code for a long-lived token, seal it in the vault,
 * and upsert a `connected_accounts` row keyed by (workspace, provider, external_id).
 *
 * On success: 302 → `/settings/connections?connected=<accountId>&provider=<id>`.
 * On failure: 302 → `/settings/connections?error=<code>` (no raw provider text).
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ provider: string }> },
): Promise<NextResponse> {
  const { provider } = await ctx.params;
  if (!isSupportedProvider(provider)) {
    return NextResponse.json(
      { ok: false, error: makeError("not_found", `unsupported provider: ${provider}`) },
      { status: 404 },
    );
  }

  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const providerError = url.searchParams.get("error");

  if (providerError) {
    return redirectWithError(req, "consent_denied");
  }
  if (!code || !state) {
    return redirectWithError(req, "missing_params");
  }

  const user = userClientFromRequest(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, error: makeError("unauthorized", "Sign in required") },
      { status: 401 },
    );
  }

  try {
    const identity = requireIdentity(await getSessionIdentity(user));
    const p = providerFor(provider);
    const redirectUri =
      provider === "instagram"
        ? process.env.META_REDIRECT_URI_INSTAGRAM!
        : process.env.META_REDIRECT_URI_FACEBOOK!;

    const cred = await p.completeAuthorization({
      workspaceId: identity.workspaceId,
      userId: identity.userId,
      state,
      code,
      redirectUri,
    });

    const service = serviceClient();
    const { data: row, error } = await service
      .from("connected_accounts")
      .upsert(
        {
          workspace_id: identity.workspaceId,
          provider,
          external_id: cred.externalId,
          handle: cred.handle,
          display_name: cred.displayName,
          avatar_url: cred.avatarUrl,
          scopes: cred.grantedScopes,
          status: "active",
          expires_at: cred.expiresAt,
          needs_reauth: false,
          token_vault_ref: cred.vaultRef,
          last_verified_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,provider,external_id" },
      )
      .select("id")
      .single();

    if (error || !row) {
      return redirectWithError(req, "persist_failed");
    }
    const accountId = row.id as ConnectedAccountId;
    const next = new URL("/settings/connections", req.url);
    next.searchParams.set("connected", accountId);
    next.searchParams.set("provider", provider);
    return NextResponse.redirect(next, { status: 302 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.envelope }, { status: 401 });
    }
    const envelope = (err as { envelope?: { code?: string } })?.envelope;
    return redirectWithError(req, envelope?.code ?? "callback_failed");
  }
}

function redirectWithError(req: NextRequest, code: string): NextResponse {
  const next = new URL("/settings/connections", req.url);
  next.searchParams.set("error", code);
  return NextResponse.redirect(next, { status: 302 });
}
