import { PROVIDER_CAPABILITIES, type AspectRatio, type DestinationBinding, type MediaAsset, type MediaAssetId, type PublicationId, type WorkspaceId } from "@repurpose/contracts";

import type { MediaTransformJobPort } from "../jobs/ports";
import type { ProcessMediaInput, ProcessMediaResult } from "./pipeline";
import { computeVariantRecipeHash } from "./recipes";

export interface PublicationMediaCompletion {
  complete(input: {
    workspaceId: WorkspaceId;
    publicationId: PublicationId;
    mediaAssetId: MediaAssetId;
    recipeHash: string;
    idempotencyKey: string;
  }): Promise<void>;
}

export function createMediaTransformJobPort(input: {
  pipeline: { process(request: ProcessMediaInput): Promise<ProcessMediaResult> };
  completion: PublicationMediaCompletion;
  recipeVersion?: string;
}): MediaTransformJobPort {
  return {
    async transformAndEnqueue(request) {
      const recipeRequest = mediaRecipeRequestForDestination(
        request.sourceAsset,
        request.destination,
        input.recipeVersion ?? "media-v1",
      );
      const aspectRatio = recipeRequest.aspectRatio;
      if (recipeRequest.recipeHash !== request.expectedRecipeHash) {
        throw new Error("media recipe hash does not match the destination request");
      }
      const result = await input.pipeline.process({
        workspaceId: request.workspaceId,
        sourceContentId: request.source.id,
        sourceUrl: request.sourceUrl,
        declaredMimeType: request.sourceAsset.mimeType,
        expectedInputHash: request.sourceAsset.checksum,
        recipeVersion: input.recipeVersion ?? "media-v1",
        expectedRecipeHash: request.expectedRecipeHash,
        provider: request.destination.provider,
        aspectRatio,
        fit: "cover",
      });
      await input.completion.complete({
        workspaceId: request.workspaceId,
        publicationId: request.publication.id,
        mediaAssetId: result.asset.id,
        recipeHash: result.recipeHash,
        idempotencyKey: request.idempotencyKey,
      });
      return { asset: result.asset, recipeHash: result.recipeHash, reused: result.reused };
    },
  };
}

export function mediaRecipeRequestForDestination(
  sourceAsset: MediaAsset,
  destination: DestinationBinding,
  recipeVersion = "media-v1",
): { aspectRatio: AspectRatio; recipeHash: string } {
  if (!PROVIDER_CAPABILITIES[destination.provider].media.includes(sourceAsset.kind)) {
    throw new Error(`${sourceAsset.kind} is not supported by ${destination.provider}`);
  }
  const aspectRatio = selectAspectRatio(
    destination.provider,
    destination.settings,
    sourceAsset.aspectRatio,
  );
  return {
    aspectRatio,
    recipeHash: computeVariantRecipeHash({
      recipeVersion,
      inputHash: sourceAsset.checksum,
      sourceKind: sourceAsset.kind,
      sourceMimeType: sourceAsset.mimeType,
      provider: destination.provider,
      aspectRatio,
      fit: "cover",
    }),
  };
}

function selectAspectRatio(
  provider: keyof typeof PROVIDER_CAPABILITIES,
  settings: Parameters<MediaTransformJobPort["transformAndEnqueue"]>[0]["destination"]["settings"],
  sourceAspectRatio: AspectRatio | null,
): AspectRatio {
  if (provider === "tiktok") return "9:16";
  if (settings.provider === "instagram" && (settings.publishAs === "reel" || settings.publishAs === "story")) return "9:16";
  if (settings.provider === "facebook" && settings.publishAs === "reel") return "9:16";
  const supported = PROVIDER_CAPABILITIES[provider].aspectRatios;
  if (sourceAspectRatio && supported.includes(sourceAspectRatio)) return sourceAspectRatio;
  return provider === "instagram" ? "4:5" : "16:9";
}
