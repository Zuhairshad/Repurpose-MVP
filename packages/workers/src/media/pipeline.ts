import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  AspectRatio,
  MediaAsset,
  MediaAssetId,
  ProviderId,
  SourceContentId,
  WorkspaceId,
} from "@repurpose/contracts";

import { fetchMediaToFile, type FetchMediaInput } from "./fetch";
import { runFfmpeg } from "./ffmpeg";
import { probeMedia } from "./probe";
import { createVariantRecipe, dimensionsForAspect, type AspectFitMode } from "./recipes";
import type { MediaRuntime } from "./runtime";
import type { MediaStorage } from "./storage";

export interface MediaAssetStore {
  findByRecipeHash(workspaceId: WorkspaceId, recipeHash: string): Promise<MediaAsset | null>;
  findByStorageKey(workspaceId: WorkspaceId, storageKey: string): Promise<MediaAsset | null>;
  findByChecksum(workspaceId: WorkspaceId, checksum: string): Promise<MediaAsset | null>;
  create(input: Omit<MediaAsset, "id" | "createdAt">): Promise<MediaAsset>;
  linkRecipe(input: {
    workspaceId: WorkspaceId;
    recipeHash: string;
    assetId: MediaAssetId;
  }): Promise<void>;
}

export interface MediaPipelineDependencies {
  assets: MediaAssetStore;
  storage: MediaStorage;
  runtime: MediaRuntime;
  fetch?: typeof fetchMediaToFile;
  probe?: typeof probeMedia;
  transform?: typeof runFfmpeg;
}

export interface ProcessMediaInput {
  workspaceId: WorkspaceId;
  sourceContentId: SourceContentId | null;
  sourceUrl: string;
  declaredMimeType: string;
  expectedInputHash?: string;
  recipeVersion: string;
  expectedRecipeHash?: string;
  provider: ProviderId;
  aspectRatio: AspectRatio;
  fit: AspectFitMode;
  solidBackground?: string;
  embeddedThirdPartyWatermark?: boolean;
}

export interface ProcessMediaResult {
  asset: MediaAsset;
  recipeHash: string;
  reused: boolean;
  passedThrough: boolean;
}

export function createMediaPipeline(deps: MediaPipelineDependencies): {
  process(input: ProcessMediaInput): Promise<ProcessMediaResult>;
} {
  const fetcher = deps.fetch ?? fetchMediaToFile;
  const prober = deps.probe ?? probeMedia;
  const transformer = deps.transform ?? runFfmpeg;
  return {
    async process(input) {
      const directory = await mkdtemp(join(tmpdir(), "repurpose-media-"));
      const sourcePath = join(directory, "source.bin");
      try {
        const fetched = await fetcher({
          url: input.sourceUrl,
          destinationPath: sourcePath,
        } satisfies FetchMediaInput);
        if (input.expectedInputHash && fetched.checksum !== input.expectedInputHash) {
          throw new Error("downloaded media checksum does not match source asset");
        }
        const sourceProbe = await prober(
          {
            path: sourcePath,
            declaredMimeType: fetched.declaredMimeType ?? input.declaredMimeType,
            ffprobePath: deps.runtime.ffprobePath,
          },
          deps.runtime.runner,
        );
        const extension = sourceProbe.kind === "video"
          ? "mp4"
          : sourceProbe.mimeType === "image/png" ? "png" : "jpg";
        const outputPath = join(directory, `output.${extension}`);
        const variant = createVariantRecipe({
          recipeVersion: input.recipeVersion,
          inputHash: fetched.checksum,
          inputPath: sourcePath,
          outputPath,
          probe: sourceProbe,
          provider: input.provider,
          aspectRatio: input.aspectRatio,
          fit: input.fit,
          solidBackground: input.solidBackground,
          embeddedThirdPartyWatermark: input.embeddedThirdPartyWatermark,
        });
        if (input.expectedRecipeHash && variant.hash !== input.expectedRecipeHash) {
          throw new Error("media recipe hash does not match requested transform");
        }
        const storageKey = `media/${variant.hash}.${variant.extension}`;
        let cached = await deps.assets.findByRecipeHash(input.workspaceId, variant.hash);
        if (!cached) {
          cached = await deps.assets.findByStorageKey(input.workspaceId, storageKey);
          if (cached) {
            await deps.assets.linkRecipe({
              workspaceId: input.workspaceId,
              recipeHash: variant.hash,
              assetId: cached.id,
            });
          }
        }
        if (cached) {
          assertAssetWorkspace(cached, input.workspaceId);
          assertVariantMetadata(cached, input.aspectRatio, variant.mimeType);
          return { asset: cached, recipeHash: variant.hash, reused: true, passedThrough: variant.passThrough };
        }

        const resultPath = variant.passThrough
          ? sourcePath
          : (await transformer(variant.recipe, {
              runner: deps.runtime.runner,
              ffmpegPath: deps.runtime.ffmpegPath,
            })).path;
        const outputChecksum = variant.passThrough ? fetched.checksum : await sha256File(resultPath);
        const checksumMatch = await deps.assets.findByChecksum(input.workspaceId, outputChecksum);
        if (checksumMatch) {
          assertAssetWorkspace(checksumMatch, input.workspaceId);
          assertVariantMetadata(checksumMatch, input.aspectRatio, variant.mimeType);
          await deps.assets.linkRecipe({
            workspaceId: input.workspaceId,
            recipeHash: variant.hash,
            assetId: checksumMatch.id,
          });
          return { asset: checksumMatch, recipeHash: variant.hash, reused: true, passedThrough: variant.passThrough };
        }
        const outputProbe = variant.passThrough
          ? sourceProbe
          : await prober({
              path: resultPath,
              declaredMimeType: variant.mimeType,
              ffprobePath: deps.runtime.ffprobePath,
            }, deps.runtime.runner);
        const expectedDimensions = dimensionsForAspect(input.aspectRatio);
        if (outputProbe.width !== expectedDimensions.width || outputProbe.height !== expectedDimensions.height) {
          throw new Error("transformed media dimensions do not match the requested variant");
        }
        const bytes = variant.passThrough ? fetched.bytes : await fileBytes(resultPath);
        await deps.storage.uploadFile({
          workspaceId: input.workspaceId,
          storageKey,
          localPath: resultPath,
          mimeType: variant.mimeType,
        });
        const asset = await deps.assets.create({
          workspaceId: input.workspaceId,
          sourceContentId: input.sourceContentId,
          kind: outputProbe.kind,
          storageKey,
          mimeType: variant.mimeType,
          bytes,
          width: outputProbe.width,
          height: outputProbe.height,
          durationMs: outputProbe.durationMs,
          aspectRatio: input.aspectRatio,
          checksum: outputChecksum,
        });
        assertAssetWorkspace(asset, input.workspaceId);
        await deps.assets.linkRecipe({
          workspaceId: input.workspaceId,
          recipeHash: variant.hash,
          assetId: asset.id,
        });
        return { asset, recipeHash: variant.hash, reused: false, passedThrough: variant.passThrough };
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function fileBytes(path: string): Promise<number> {
  let bytes = 0;
  for await (const chunk of createReadStream(path)) bytes += (chunk as Buffer).byteLength;
  return bytes;
}

function assertAssetWorkspace(asset: MediaAsset, workspaceId: WorkspaceId): void {
  if (asset.workspaceId !== workspaceId) throw new Error("media asset workspace mismatch");
}

function assertVariantMetadata(
  asset: MediaAsset,
  aspectRatio: AspectRatio,
  mimeType: string,
): void {
  const expected = dimensionsForAspect(aspectRatio);
  if (
    asset.mimeType !== mimeType ||
    asset.aspectRatio !== aspectRatio ||
    asset.width !== expected.width ||
    asset.height !== expected.height
  ) {
    throw new Error("cached media variant metadata does not match its recipe");
  }
}
