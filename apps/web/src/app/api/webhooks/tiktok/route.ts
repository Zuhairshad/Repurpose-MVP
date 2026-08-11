import { NextResponse, type NextRequest } from "next/server";
import { makeError } from "@repurpose/contracts";
import {
  parseTikTokWebhook,
  verifyTikTokSignature,
  webhookDedupeKey,
  webhookMetadataHashes,
} from "@repurpose/providers";
import {
  asDatabaseClient,
  createPostgresWebhookDeliveryStore,
  resolveWebhookTargets,
  type WebhookEventKind,
} from "@repurpose/workers";

import { serviceClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * TikTok content-posting webhook target. Signature verification happens over
 * the exact raw bytes and a five-minute replay window. Verified normalized
 * metadata is persisted with its processing request in one transaction; raw
 * bodies and signatures are discarded without logging.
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
  const signatureHeader = req.headers.get("tiktok-signature");
  try {
    verifyTikTokSignature({
      rawBody,
      signatureHeader,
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
  const hashes = webhookMetadataHashes({
    rawBody,
    verificationHeaders: { "tiktok-signature": signatureHeader ?? "" },
  });
  try {
    const database = asDatabaseClient(serviceClient());
    const eventKind = tikTokEventKind(payload.event);
    const targets = await resolveWebhookTargets({
      database,
      provider: "tiktok",
      externalAccountIds: [payload.userOpenId],
      eventKind,
    });
    await createPostgresWebhookDeliveryStore(database).recordVerified({
      provider: "tiktok",
      providerDeliveryId: hashes.payloadHash,
      dedupeKey,
      headersHash: hashes.headersHash,
      payloadHash: hashes.payloadHash,
      targets,
    });
  } catch {
    return new NextResponse("temporarily unavailable", { status: 503 });
  }

  return new NextResponse("ok", { status: 200 });
}

function tikTokEventKind(event: string): WebhookEventKind {
  if (event.startsWith("authorization.")) return "connection.changed";
  if (event.startsWith("post.publish.")) return "publication.changed";
  return "source.changed";
}
