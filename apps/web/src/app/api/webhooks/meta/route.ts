import { NextResponse, type NextRequest } from "next/server";
import { makeError } from "@repurpose/contracts";
import {
  metaVerifyChallenge,
  parseMetaPayload,
  verifyMetaSignature,
  webhookDedupeKey,
} from "@repurpose/providers";

/**
 * Meta webhook endpoint (Graph API subscription target).
 *
 *   GET  — one-time subscription verification handshake
 *   POST — signed change notification; return 200 within budget then work
 *          off the outbox. Bad signatures return `401` with no verification
 *          detail; no raw body or signature is ever logged.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(req: NextRequest): NextResponse {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: makeError("not_implemented", "verify token not configured") },
      { status: 501 },
    );
  }
  const result = metaVerifyChallenge({ mode, token, challenge, expectedToken: expected });
  if (!result.ok) {
    return new NextResponse("forbidden", { status: 403 });
  }
  return new NextResponse(result.challenge, {
    status: 200,
    headers: { "content-type": "text/plain" },
  });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) {
    return NextResponse.json(
      { ok: false, error: makeError("not_implemented", "META_APP_SECRET missing") },
      { status: 501 },
    );
  }

  const rawBody = new Uint8Array(await req.arrayBuffer());
  const signatureHeader = req.headers.get("x-hub-signature-256");
  const verified = verifyMetaSignature({
    rawBody,
    signatureHeader,
    appSecret,
  });
  if (!verified) {
    return new NextResponse("unauthorized", { status: 401 });
  }

  const payload = parseMetaPayload(rawBody);
  if (!payload) {
    return new NextResponse("bad request", { status: 400 });
  }

  const deliveryId = req.headers.get("x-hub-delivery-id");
  const dedupeKey = webhookDedupeKey({
    provider: payload.object === "instagram" ? "instagram" : "facebook",
    deliveryId,
    rawBody,
  });

  // TODO(CP7): persist to webhook_deliveries + enqueue outbox row. Until
  // migration-0002 lands we ACK the delivery so Meta stops retrying while we
  // wire up async processing.
  void dedupeKey;

  return new NextResponse("ok", { status: 200 });
}
