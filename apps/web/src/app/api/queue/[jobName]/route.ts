import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { assertCanPublishWithDb } from "@repurpose/config";
import { makeError } from "@repurpose/contracts";
import type { Provider } from "@repurpose/providers";
import {
  asDatabaseClient,
  createMediaPipeline,
  createMediaStorage,
  createMediaTransformJobPort,
  createPostgresMediaAssetStore,
  createPostgresJobDependencies,
  createPostgresWebhookDeliveryStore,
  createPostgresPublicationMediaCompletion,
  dispatchJob,
  makeMediaTransformHandler,
  makeConnectionRefreshHandler,
  makePublicationDispatchHandler,
  makePublicationReconcileHandler,
  makeSourceIngestHandler,
  makeWebhookProcessHandler,
  makeWorkflowTriggerHandler,
  parseJobRequest,
  resolveMediaRuntime,
  type AssetUrlSigner,
  type AnyJobRequest,
  type JobHandlerRegistry,
  type MediaTransformJobPort,
} from "@repurpose/workers";

import { configuredProviderFor, SUPPORTED_PROVIDERS } from "@/lib/providers";
import { serviceClient } from "@/lib/supabase";

/**
 * POST /api/queue/:jobName
 *
 * Authenticated worker consumer switchboard. Native Vercel Queue triggers can
 * replace the forwarding adapter later; the cron-drained fallback uses the
 * same CRON_SECRET bearer credential and typed envelope.
 */
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ jobName: string }> },
): Promise<NextResponse> {
  if (!hasValidInternalCredential(req)) {
    return NextResponse.json(
      { ok: false, error: makeError("unauthorized", "unauthorized") },
      { status: 401 },
    );
  }

  const { jobName } = await ctx.params;
  let envelope: AnyJobRequest;
  try {
    const raw = await req.json();
    envelope = parseJobRequest(raw, jobName);
  } catch {
    return NextResponse.json(
      { ok: false, error: makeError("validation_failed", "invalid job envelope") },
      { status: 400 },
    );
  }

  let result;
  try {
    result = await dispatchJob(registryFor(envelope), envelope);
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: makeError("internal_error", "worker execution failed", {
          userMessage: "Worker execution is temporarily unavailable.",
          retryable: true,
        }),
      },
      { status: 503 },
    );
  }
  if (result.outcome === "failed" && result.error?.code === "not_implemented") {
    return NextResponse.json(
      {
        ok: false,
        error: makeError("not_implemented", result.error.message, {
          userMessage: "Queue handler is not enabled in this build.",
        }),
      },
      { status: 501 },
    );
  }
  // A retry must be a non-2xx response so the outbox row remains pending.
  const status = result.outcome === "retry" ? 503 : 200;
  return NextResponse.json({ ok: true, data: result }, { status });
}

function registryFor(envelope: AnyJobRequest): JobHandlerRegistry {
  const client = serviceClient();
  const database = asDatabaseClient(client);
  const providers: Record<string, Provider> = {};
  if (
    envelope.name === "source.ingest" ||
    envelope.name === "publication.dispatch" ||
    envelope.name === "publication.reconcile" ||
    envelope.name === "connection.refresh"
  ) {
    for (const id of SUPPORTED_PROVIDERS) {
      const provider = configuredProviderFor(id);
      if (provider) providers[id] = provider;
    }
  }

  const signer: AssetUrlSigner = {
    async signAssetUrl({ workspaceId, storageKey, ttlSeconds }) {
      if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 15 * 60) {
        throw new Error("asset signed URL TTL must be between 1 and 900 seconds");
      }
      const bucket = process.env.MEDIA_STORAGE_BUCKET;
      if (!bucket) throw new Error("MEDIA_STORAGE_BUCKET is required");
      const clean = storageKey.replace(/^\/+/, "");
      if (!clean || clean.includes("..") || /^https?:/i.test(clean)) {
        throw new Error("invalid media storage key");
      }
      const scoped = clean.startsWith(`${workspaceId}/`)
        ? clean
        : `${workspaceId}/${clean}`;
      const { data, error } = await client.storage
        .from(bucket)
        .createSignedUrl(scoped, ttlSeconds);
      if (error || !data?.signedUrl) throw new Error("asset URL signing failed");
      return {
        url: data.signedUrl,
        expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      };
    },
  };
  let mediaTransforms: MediaTransformJobPort | undefined;
  if (envelope.name === "media.transform") {
    const bucket = process.env.MEDIA_STORAGE_BUCKET;
    if (!bucket) throw new Error("MEDIA_STORAGE_BUCKET is required");
    const storage = createMediaStorage({
      bucket,
      forWorkspace: (workspaceId) => ({
        async upload(requestBucket, path, body, options) {
          const { data, error } = await client.storage
            .from(requestBucket)
            .upload(`${workspaceId}/${path}`, body, {
              contentType: options?.contentType,
              upsert: options?.upsert,
              cacheControl: options?.cacheControl,
            });
          if (error || !data) throw new Error("media storage upload failed");
          return { path: data.path };
        },
        async createSignedUrl(requestBucket, path, expiresIn) {
          const { data, error } = await client.storage
            .from(requestBucket)
            .createSignedUrl(`${workspaceId}/${path}`, expiresIn);
          if (error || !data?.signedUrl) throw new Error("media storage signing failed");
          return data.signedUrl;
        },
      }),
    });
    mediaTransforms = createMediaTransformJobPort({
      pipeline: createMediaPipeline({
        assets: createPostgresMediaAssetStore(database),
        storage,
        runtime: resolveMediaRuntime(process.env),
      }),
      completion: createPostgresPublicationMediaCompletion(database),
    });
  }

  const dependencies = createPostgresJobDependencies({
    database,
    providers,
    signer,
    mediaTransforms,
    publishGate: (target) => assertCanPublishWithDb(target, client),
  });

  return {
    "source.ingest": makeSourceIngestHandler(dependencies),
    "media.transform": makeMediaTransformHandler(dependencies),
    "workflow.trigger": makeWorkflowTriggerHandler(dependencies),
    "publication.dispatch": makePublicationDispatchHandler(dependencies),
    "publication.reconcile": makePublicationReconcileHandler(dependencies),
    "webhook.process": makeWebhookProcessHandler(
      createPostgresWebhookDeliveryStore(database),
    ),
    "connection.refresh": makeConnectionRefreshHandler(dependencies),
  };
}

function hasValidInternalCredential(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const authorization = req.headers.get("authorization");
  if (!secret || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
