import { PROVIDER_CAPABILITIES, type AspectRatio, type ProviderId } from "@repurpose/contracts";

import { recipeHash } from "../runtime/idempotency";
import type { FfmpegRecipe } from "./ffmpeg";
import type { MediaProbe } from "./probe";

export type AspectFitMode = "cover" | "contain" | "blur-bg" | "solid-bg";

export interface VariantRecipeInput {
  recipeVersion: string;
  inputHash: string;
  inputPath: string;
  outputPath: string;
  probe: MediaProbe;
  provider: ProviderId;
  aspectRatio: AspectRatio;
  fit: AspectFitMode;
  solidBackground?: string;
  frameRateCap?: number;
  videoBitrateKbps?: number;
  audioBitrateKbps?: number;
  maxOutputBytes?: number;
  timeoutMs?: number;
  embeddedThirdPartyWatermark?: boolean;
}

export interface VariantRecipe {
  hash: string;
  paramsJson: string;
  extension: "mp4" | "jpg" | "png";
  mimeType: "video/mp4" | "image/jpeg" | "image/png";
  passThrough: boolean;
  recipe: FfmpegRecipe;
}

export interface VariantRecipeIntentInput {
  recipeVersion: string;
  inputHash: string;
  sourceKind: "image" | "video";
  sourceMimeType: string;
  provider: ProviderId;
  aspectRatio: AspectRatio;
  fit: AspectFitMode;
  solidBackground?: string;
  frameRateCap?: number;
  videoBitrateKbps?: number;
  audioBitrateKbps?: number;
}

export class MediaTransformNotImplementedError extends Error {
  readonly code = "not_implemented";

  constructor(readonly reason: "third_party_watermark") {
    super("embedded third-party watermarks are not modified");
    this.name = "MediaTransformNotImplementedError";
  }
}

export function createVariantRecipe(input: VariantRecipeInput): VariantRecipe {
  if (input.embeddedThirdPartyWatermark) {
    throw new MediaTransformNotImplementedError("third_party_watermark");
  }
  const capability = PROVIDER_CAPABILITIES[input.provider];
  if (input.probe.kind === "video") {
    if (input.probe.durationMs === null) throw new Error("video duration is required for provider validation");
    if (input.probe.durationMs < capability.minVideoSeconds * 1000 || input.probe.durationMs > capability.maxVideoSeconds * 1000) {
      throw new Error(`video duration is outside ${input.provider} limits`);
    }
  }

  const intent = computeVariantRecipeIntent({
    recipeVersion: input.recipeVersion,
    inputHash: input.inputHash,
    sourceKind: input.probe.kind,
    sourceMimeType: input.probe.mimeType,
    provider: input.provider,
    aspectRatio: input.aspectRatio,
    fit: input.fit,
    solidBackground: input.solidBackground,
    frameRateCap: input.frameRateCap,
    videoBitrateKbps: input.videoBitrateKbps,
    audioBitrateKbps: input.audioBitrateKbps,
  });
  const {
    dimensions,
    frameRateCap,
    videoBitrateKbps,
    audioBitrateKbps,
    background,
    extension,
    mimeType,
    paramsJson,
  } = intent;
  const filter = buildFilterGraph({
    fit: input.fit,
    width: dimensions.width,
    height: dimensions.height,
    background,
    rotation: input.probe.rotationDegrees,
    hdrToSdr: input.probe.isHdr,
  });
  const frameRate = input.probe.kind === "video" &&
    (input.probe.frameRate === null || input.probe.frameRate > frameRateCap)
    ? frameRateCap
    : null;
  const passThrough =
    input.probe.rotationDegrees === 0 &&
    !input.probe.isHdr &&
    input.probe.width === dimensions.width &&
    input.probe.height === dimensions.height &&
    frameRate === null &&
    input.probe.mimeType === mimeType;

  return {
    hash: intent.hash,
    paramsJson,
    extension,
    mimeType,
    passThrough,
    recipe: {
      inputPath: input.inputPath,
      outputPath: input.outputPath,
      format: extension === "mp4" ? "mp4" : extension === "png" ? "png" : "jpeg",
      videoCodec: extension === "mp4" ? "libx264" : extension === "png" ? "png" : "mjpeg",
      audioCodec: input.probe.kind === "video" && input.probe.hasAudio ? "aac" : "none",
      videoBitrateKbps,
      audioBitrateKbps: input.probe.kind === "video" && input.probe.hasAudio ? audioBitrateKbps : null,
      frameRate,
      filterGraph: passThrough ? null : filter.graph,
      complexFilter: passThrough ? false : filter.complex,
      maxOutputBytes: input.maxOutputBytes ?? 500 * 1024 * 1024,
      timeoutMs: input.timeoutMs ?? 10 * 60 * 1000,
    },
  };
}

export function computeVariantRecipeHash(input: VariantRecipeIntentInput): string {
  return computeVariantRecipeIntent(input).hash;
}

function computeVariantRecipeIntent(input: VariantRecipeIntentInput) {
  if (!input.recipeVersion.trim()) throw new Error("recipeVersion is required");
  if (!/^[a-f0-9]{64}$/i.test(input.inputHash)) throw new Error("inputHash must be a SHA-256 hex digest");
  if (!PROVIDER_CAPABILITIES[input.provider].aspectRatios.includes(input.aspectRatio)) {
    throw new Error(`${input.aspectRatio} is not supported by ${input.provider}`);
  }
  if (!PROVIDER_CAPABILITIES[input.provider].media.includes(input.sourceKind)) {
    throw new Error(`${input.sourceKind} is not supported by ${input.provider}`);
  }
  const dimensions = dimensionsForAspect(input.aspectRatio);
  const frameRateCap = boundedInteger(input.frameRateCap ?? 30, 1, 60, "frameRateCap");
  const videoBitrateKbps = boundedInteger(input.videoBitrateKbps ?? 5_000, 100, 50_000, "videoBitrateKbps");
  const audioBitrateKbps = boundedInteger(input.audioBitrateKbps ?? 128, 32, 512, "audioBitrateKbps");
  const background = normalizeColor(input.solidBackground ?? "#000000");
  const extension = input.sourceKind === "video"
    ? "mp4" as const
    : input.sourceMimeType === "image/png" ? "png" as const : "jpg" as const;
  const mimeType = extension === "mp4"
    ? "video/mp4" as const
    : extension === "png" ? "image/png" as const : "image/jpeg" as const;
  const paramsJson = canonicalJson({
    provider: input.provider,
    aspectRatio: input.aspectRatio,
    fit: input.fit,
    width: dimensions.width,
    height: dimensions.height,
    frameRateCap,
    videoBitrateKbps,
    audioBitrateKbps,
    background,
    output: extension,
  });
  return {
    hash: recipeHash({ recipeVersion: input.recipeVersion, inputHash: input.inputHash, paramsJson }),
    dimensions,
    frameRateCap,
    videoBitrateKbps,
    audioBitrateKbps,
    background,
    extension,
    mimeType,
    paramsJson,
  };
}

export function dimensionsForAspect(aspectRatio: AspectRatio): { width: number; height: number } {
  return DIMENSIONS[aspectRatio];
}

function buildFilterGraph(input: {
  fit: AspectFitMode;
  width: number;
  height: number;
  background: string;
  rotation: MediaProbe["rotationDegrees"];
  hdrToSdr: boolean;
}): { graph: string; complex: boolean } {
  const prefix: string[] = [];
  if (input.rotation === 90) prefix.push("transpose=clock");
  else if (input.rotation === 270) prefix.push("transpose=cclock");
  else if (input.rotation === 180) prefix.push("hflip", "vflip");
  if (input.hdrToSdr) {
    prefix.push(
      "zscale=t=linear:npl=100",
      "format=gbrpf32le",
      "zscale=p=bt709",
      "tonemap=hable:desat=0",
      "zscale=t=bt709:m=bt709:r=tv",
      "format=yuv420p",
    );
  }
  const start = prefix.length > 0 ? `${prefix.join(",")},` : "";
  const { width, height } = input;
  if (input.fit === "cover") {
    return {
      graph: `${start}scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`,
      complex: false,
    };
  }
  if (input.fit === "contain" || input.fit === "solid-bg") {
    const color = input.fit === "contain" ? "black" : input.background;
    return {
      graph: `${start}scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:-1:-1:color=${color}`,
      complex: false,
    };
  }
  return {
    graph: `[0:v]${start}split=2[bg][fg];[bg]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=20[blurred];[fg]scale=${width}:${height}:force_original_aspect_ratio=decrease[front];[blurred][front]overlay=(W-w)*0.5:(H-h)*0.5[outv]`,
    complex: true,
  };
}

function canonicalJson(value: Record<string, unknown>): string {
  const sorted = Object.keys(value).sort().reduce<Record<string, unknown>>((result, key) => {
    result[key] = value[key];
    return result;
  }, {});
  return JSON.stringify(sorted);
}

function normalizeColor(value: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error("solid background must be a six-digit hex color");
  return `0x${value.slice(1).toLowerCase()}`;
}

function boundedInteger(value: number, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be between ${min} and ${max}`);
  }
  return value;
}

const DIMENSIONS: Readonly<Record<AspectRatio, { width: number; height: number }>> = {
  "1:1": { width: 1080, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
};
