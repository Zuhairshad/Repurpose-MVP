import { NextResponse, type NextRequest } from "next/server";
import { makeError } from "@repurpose/contracts";
import {
  parseTikTokWebhook,
  verifyTikTokSignature,
  webhookDedupeKey,
} from "@repurpose/providers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * TikTok content-posting webhook target. Signature verification happens over
 * the exact raw bytes and a five-minute replay window. CP7 persists the
 * verified delivery and enqueues processing; until then this endpoint ACKs
 * valid payloads without logging the body or signature.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  if (!clientKey || !clientSecret) {
    return NextResponse.json(
      { ok: false, error: makeError("not_implemented", "TikTok webhook is not configured") },
      { status: 501 },
    );
  }

  const rawBody = new Uint8Array(await req.arrayBuffer());
  try {
    verifyTikTokSignature({
      rawBody,
      signatureHeader: req.headers.get("tiktok-signature"),
      clientSecret,
    });
  } catch {
    return new NextResponse("unauthorized", { status: 401 });
  }

  const payload = parseTikTokWebhook(rawBody);
  if (!payload || payload.clientKey !== clientKey) {
    return new NextResponse("bad request", { status: 400 });
  }

  const dedupeKey = webhookDedupeKey({
    provider: "tiktok",
    deliveryId: null,
    rawBody,
  });
  // TODO(CP7): insert verified metadata in webhook_deliveries and enqueue the
  // outbox job. Never persist raw body, signature, or content fields.
  void dedupeKey;

  return new NextResponse("ok", { status: 200 });
}
