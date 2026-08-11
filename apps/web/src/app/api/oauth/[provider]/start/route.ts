import { NextResponse, type NextRequest } from "next/server";
import { AuthError, getSessionIdentity, requireIdentity } from "@repurpose/auth";
import { makeError } from "@repurpose/contracts";

import { userClientFromRequest } from "@/lib/supabase";
import { isSupportedProvider, providerFor } from "@/lib/providers";

export const dynamic = "force-dynamic";

/**
 * GET /api/oauth/:provider/start
 *
 * Redirects the caller to the provider's authorize dialog. Session-authenticated;
 * writes an `oauth_transactions` row bound to (workspace, user, provider) that
 * `/callback` consumes exactly once.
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

  const user = userClientFromRequest(req);
  if (!user) {
    return NextResponse.json(
      {
        ok: false,
        error: makeError("unauthorized", "Sign in required", {
          userMessage: "Please sign in to connect an account.",
        }),
      },
      { status: 401 },
    );
  }

  try {
    const identity = requireIdentity(await getSessionIdentity(user));
    const p = providerFor(provider);
    const url = new URL(req.url);
    const returnTo = url.searchParams.get("returnTo") ?? "/settings/connections";
    const result = await p.startAuthorization({
      workspaceId: identity.workspaceId,
      userId: identity.userId,
      returnTo,
      redirectUri: extractRedirectUri(provider as "instagram" | "facebook"),
    });
    return NextResponse.redirect(result.authorizeUrl, { status: 302 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.envelope }, { status: 401 });
    }
    const message = err instanceof Error ? err.message : "unknown";
    return NextResponse.json(
      {
        ok: false,
        error: makeError("internal_error", `oauth start failed: ${message}`, {
          retryable: true,
        }),
      },
      { status: 500 },
    );
  }
}

function extractRedirectUri(provider: "instagram" | "facebook"): string {
  const uri =
    provider === "instagram"
      ? process.env.META_REDIRECT_URI_INSTAGRAM
      : process.env.META_REDIRECT_URI_FACEBOOK;
  if (!uri) throw new Error(`missing META_REDIRECT_URI_${provider.toUpperCase()}`);
  return uri;
}
