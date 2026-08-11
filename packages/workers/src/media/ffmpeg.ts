import { stat, unlink } from "node:fs/promises";
import { extname, isAbsolute } from "node:path";

import { localArgvRunner, type ArgvRunner } from "./process";

export interface FfmpegRecipe {
  inputPath: string;
  outputPath: string;
  format: "mp4" | "jpeg" | "png";
  videoCodec: "libx264" | "mjpeg" | "png";
  audioCodec: "aac" | "none";
  videoBitrateKbps: number;
  audioBitrateKbps: number | null;
  frameRate: number | null;
  filterGraph: string | null;
  complexFilter?: boolean;
  maxOutputBytes: number;
  timeoutMs: number;
}

export async function runFfmpeg(
  recipe: FfmpegRecipe,
  options: { runner?: ArgvRunner; ffmpegPath?: string } = {},
): Promise<{ path: string; bytes: number }> {
  validateRecipe(recipe);
  const args = buildFfmpegArgs(recipe);
  try {
    const result = await (options.runner ?? localArgvRunner).run({
      executable: options.ffmpegPath ?? "ffmpeg",
      args,
      timeoutMs: recipe.timeoutMs,
      maxOutputBytes: 1024 * 1024,
      watchFile: recipe.outputPath,
      maxWatchFileBytes: recipe.maxOutputBytes,
    });
    if (result.exitCode !== 0) throw new Error("ffmpeg transformation failed");
    const output = await stat(recipe.outputPath);
    if (!output.isFile() || output.size < 1) throw new Error("ffmpeg did not produce an output file");
    if (output.size > recipe.maxOutputBytes) throw new Error("ffmpeg output exceeds byte limit");
    return { path: recipe.outputPath, bytes: output.size };
  } catch (error) {
    await unlink(recipe.outputPath).catch(() => undefined);
    throw error;
  }
}

export function buildFfmpegArgs(recipe: FfmpegRecipe): readonly string[] {
  validateRecipe(recipe);
  const args = [
    "-nostdin",
    "-hide_banner",
    "-loglevel", "error",
    "-y",
    "-i", recipe.inputPath,
    "-map_metadata", "-1",
  ];
  if (recipe.filterGraph) {
    if (recipe.complexFilter) args.push("-filter_complex", recipe.filterGraph, "-map", "[outv]", "-map", "0:a?");
    else args.push("-vf", recipe.filterGraph);
  }
  if (recipe.frameRate !== null) args.push("-r", String(recipe.frameRate));
  args.push("-c:v", recipe.videoCodec, "-b:v", `${recipe.videoBitrateKbps}k`);
  if (recipe.audioCodec === "none") {
    args.push("-an");
  } else {
    args.push("-c:a", recipe.audioCodec, "-b:a", `${recipe.audioBitrateKbps}k`);
  }
  if (recipe.format === "mp4") args.push("-movflags", "+faststart", "-f", "mp4");
  else if (recipe.format === "jpeg") args.push("-f", "image2", "-frames:v", "1");
  else args.push("-f", "image2", "-frames:v", "1");
  args.push("--", recipe.outputPath);
  return args;
}

function validateRecipe(recipe: FfmpegRecipe): void {
  for (const [label, value] of [["input", recipe.inputPath], ["output", recipe.outputPath]] as const) {
    if (!isAbsolute(value) || value.includes("\0") || /^https?:/i.test(value)) {
      throw new Error(`ffmpeg ${label} path must be an absolute local path`);
    }
  }
  if (recipe.inputPath === recipe.outputPath) throw new Error("ffmpeg input and output paths must differ");
  const expectedExtensions: Readonly<Record<FfmpegRecipe["format"], readonly string[]>> = {
    mp4: [".mp4"],
    jpeg: [".jpg", ".jpeg"],
    png: [".png"],
  };
  if (!expectedExtensions[recipe.format].includes(extname(recipe.outputPath).toLowerCase())) {
    throw new Error("ffmpeg output extension does not match format");
  }
  positiveInteger(recipe.videoBitrateKbps, "video bitrate");
  positiveInteger(recipe.maxOutputBytes, "maximum output bytes");
  positiveInteger(recipe.timeoutMs, "ffmpeg timeout");
  if (recipe.audioCodec === "aac") positiveInteger(recipe.audioBitrateKbps, "audio bitrate");
  if (recipe.frameRate !== null && (!Number.isFinite(recipe.frameRate) || recipe.frameRate < 1 || recipe.frameRate > 120)) {
    throw new Error("ffmpeg frame rate must be between 1 and 120");
  }
  if (recipe.filterGraph) assertSafeFilterGraph(recipe.filterGraph);
  if (recipe.complexFilter && !recipe.filterGraph?.trim().endsWith("[outv]")) {
    throw new Error("ffmpeg complex filter must produce [outv]");
  }
}

function assertSafeFilterGraph(value: string): void {
  const lowered = value.toLowerCase();
  if (
    value.length > 4096 ||
    value.includes("\0") ||
    /(?:^|[=,:;])(?:a?movie|subtitles|zmq|sendcmd|concat)(?:=|,|:|;|$)/i.test(value) ||
    lowered.includes("http:") ||
    lowered.includes("https:") ||
    lowered.includes("file:") ||
    value.includes("/") ||
    value.includes("\\")
  ) {
    throw new Error("ffmpeg filter graph contains an unsafe source");
  }
  for (const segment of value.split(/[;,]/)) {
    const normalized = segment.trim()
      .replace(/^(?:\[[^\]]+\])+/, "")
      .replace(/(?:\[[^\]]+\])+$/, "");
    const name = normalized.split("=", 1)[0] ?? "";
    if (!(SAFE_FILTERS as readonly string[]).includes(name)) {
      throw new Error("ffmpeg filter graph contains an unsupported filter");
    }
  }
}

function positiveInteger(value: number | null, label: string): void {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive integer`);
  }
}

const SAFE_FILTERS = [
  "transpose",
  "hflip",
  "vflip",
  "zscale",
  "format",
  "tonemap",
  "scale",
  "crop",
  "pad",
  "split",
  "boxblur",
  "overlay",
] as const;
