import { open, stat } from "node:fs/promises";

import { localArgvRunner, type ArgvRunner } from "./process";

export interface MediaProbe {
  kind: "image" | "video";
  mimeType: SupportedMediaMime;
  container: string;
  width: number;
  height: number;
  durationMs: number | null;
  frameRate: number | null;
  rotationDegrees: 0 | 90 | 180 | 270;
  hasAudio: boolean;
  isHdr: boolean;
}

export type SupportedMediaMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/gif"
  | "video/mp4"
  | "video/quicktime"
  | "video/webm";

export interface ProbeMediaInput {
  path: string;
  declaredMimeType: string;
  ffprobePath?: string;
  timeoutMs?: number;
  maxInputBytes?: number;
  maxWidth?: number;
  maxHeight?: number;
  maxPixels?: number;
  maxDurationMs?: number;
  maxDecodedPixelFrames?: number;
}

export async function probeMedia(
  input: ProbeMediaInput,
  runner: ArgvRunner = localArgvRunner,
): Promise<MediaProbe> {
  const fileStat = await stat(input.path);
  if (!fileStat.isFile() || fileStat.size < 16) throw new Error("media container is truncated");
  if (fileStat.size > (input.maxInputBytes ?? 500 * 1024 * 1024)) {
    throw new Error("media input exceeds byte limit");
  }
  const header = await readHeader(input.path, 32);
  const detectedMime = detectMediaMime(header);
  if (!detectedMime) throw new Error("media container is unsupported or truncated");
  const declaredMime = normalizeMime(input.declaredMimeType);
  if (detectedMime !== declaredMime) {
    throw new Error("declared MIME type does not match media container");
  }

  const result = await runner.run({
    executable: input.ffprobePath ?? "ffprobe",
    args: [
      "-v", "error",
      "-print_format", "json",
      "-show_streams",
      "-show_format",
      "--",
      input.path,
    ],
    timeoutMs: input.timeoutMs ?? 30_000,
    maxOutputBytes: 2 * 1024 * 1024,
  });
  if (result.exitCode !== 0) throw new Error("ffprobe rejected the media container");
  const document = parseProbeDocument(result.stdout);
  const video = document.streams.find((stream) => stream.codec_type === "video");
  if (!video) throw new Error("media has no visual stream");

  const width = positiveNumber(video.width, "media width");
  const height = positiveNumber(video.height, "media height");
  const maxWidth = input.maxWidth ?? 8192;
  const maxHeight = input.maxHeight ?? 8192;
  const maxPixels = input.maxPixels ?? 67_108_864;
  if (width > maxWidth || height > maxHeight || width * height > maxPixels) {
    throw new Error("media dimensions exceed decode limits");
  }

  const kind = detectedMime.startsWith("image/") ? "image" : "video";
  const durationMs = kind === "image"
    ? null
    : parseDurationMs(video.duration ?? document.format.duration);
  if (durationMs !== null && durationMs > (input.maxDurationMs ?? 6 * 60 * 60 * 1000)) {
    throw new Error("media duration exceeds decode limits");
  }
  const frameRate = parseFrameRate(video.avg_frame_rate ?? video.r_frame_rate);
  if (frameRate !== null && frameRate > 240) throw new Error("media frame rate exceeds decode limits");
  if (durationMs !== null && frameRate !== null) {
    const decodedPixelFrames = width * height * frameRate * (durationMs / 1000);
    if (decodedPixelFrames > (input.maxDecodedPixelFrames ?? 100_000_000_000)) {
      throw new Error("media decoded workload exceeds limits");
    }
  }

  return {
    kind,
    mimeType: detectedMime,
    container: stringValue(document.format.format_name) ?? detectedMime.split("/", 2)[1]!,
    width,
    height,
    durationMs,
    frameRate,
    rotationDegrees: parseRotation(video),
    hasAudio: document.streams.some((stream) => stream.codec_type === "audio"),
    isHdr: video.color_transfer === "smpte2084" || video.color_transfer === "arib-std-b67",
  };
}

export function detectMediaMime(header: Uint8Array): SupportedMediaMime | null {
  const bytes = Buffer.from(header);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.subarray(0, 6).toString("ascii") === "GIF87a" || bytes.subarray(0, 6).toString("ascii") === "GIF89a") return "image/gif";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp") {
    return bytes.subarray(8, 12).toString("ascii") === "qt  " ? "video/quicktime" : "video/mp4";
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  return null;
}

async function readHeader(path: string, length: number): Promise<Uint8Array> {
  const file = await open(path, "r");
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

interface ProbeDocument {
  streams: ProbeStream[];
  format: Record<string, unknown>;
}

interface ProbeStream extends Record<string, unknown> {
  codec_type?: unknown;
  width?: unknown;
  height?: unknown;
  duration?: unknown;
  avg_frame_rate?: unknown;
  r_frame_rate?: unknown;
  color_transfer?: unknown;
  tags?: unknown;
  side_data_list?: unknown;
}

function parseProbeDocument(value: string): ProbeDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("ffprobe returned invalid JSON");
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.streams) || !isRecord(parsed.format)) {
    throw new Error("ffprobe returned an invalid document");
  }
  if (parsed.streams.some((stream) => !isRecord(stream))) {
    throw new Error("ffprobe returned an invalid stream");
  }
  return { streams: parsed.streams as ProbeStream[], format: parsed.format };
}

function parseRotation(stream: ProbeStream): 0 | 90 | 180 | 270 {
  let raw: unknown;
  if (isRecord(stream.tags)) raw = stream.tags.rotate;
  if (Array.isArray(stream.side_data_list)) {
    const entry = stream.side_data_list.find((item) => isRecord(item) && item.rotation !== undefined);
    if (isRecord(entry)) raw = entry.rotation;
  }
  const number = typeof raw === "string" ? Number(raw) : raw;
  if (typeof number !== "number" || !Number.isFinite(number)) return 0;
  const normalized = ((Math.round(number) % 360) + 360) % 360;
  return normalized === 90 || normalized === 180 || normalized === 270 ? normalized : 0;
}

function parseDurationMs(value: unknown): number | null {
  if (value === undefined || value === null || value === "N/A") return null;
  const seconds = typeof value === "string" ? Number(value) : value;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    throw new Error("media duration is invalid");
  }
  return Math.round(seconds * 1000);
}

function parseFrameRate(value: unknown): number | null {
  if (typeof value !== "string" || value === "0/0") return null;
  const [numeratorRaw, denominatorRaw] = value.split("/", 2);
  const numerator = Number(numeratorRaw);
  const denominator = Number(denominatorRaw ?? "1");
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0 || numerator < 0) {
    throw new Error("media frame rate is invalid");
  }
  return numerator / denominator;
}

function normalizeMime(value: string): SupportedMediaMime {
  const normalized = value.split(";", 1)[0]?.trim().toLowerCase();
  if ((SUPPORTED_MIMES as readonly string[]).includes(normalized ?? "")) {
    return normalized as SupportedMediaMime;
  }
  throw new Error("declared MIME type is unsupported");
}

function positiveNumber(value: unknown, label: string): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${label} is invalid`);
  }
  return parsed;
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const SUPPORTED_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
] as const satisfies readonly SupportedMediaMime[];
