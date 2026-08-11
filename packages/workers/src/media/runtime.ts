import { isAbsolute } from "node:path";

import type { ArgvRunner } from "./process";

export type MediaRuntime =
  | { kind: "local"; ffmpegPath: string; ffprobePath: string; runner?: undefined }
  | { kind: "function"; ffmpegPath: string; ffprobePath: string; runner?: undefined }
  | { kind: "sandbox"; ffmpegPath: string; ffprobePath: string; runner: ArgvRunner };

/**
 * Fail-closed runtime selection. Production binary/SDK paths are injected by
 * the app after Session A accepts the CP4 dependency request; they are never
 * guessed from undeclared packages or an undocumented HTTP endpoint.
 */
export function resolveMediaRuntime(
  env: Readonly<Record<string, string | undefined>>,
  available: {
    functionBinaries?: { ffmpegPath: string; ffprobePath: string };
    sandboxRunner?: ArgvRunner;
  } = {},
): MediaRuntime {
  const requested = env.MEDIA_RUNTIME ?? (env.NODE_ENV === "production" ? null : "local");
  if (requested === "local") {
    if (env.NODE_ENV === "production") throw new Error("local media runtime is disabled in production");
    return { kind: "local", ffmpegPath: "ffmpeg", ffprobePath: "ffprobe" };
  }
  if (requested === "function") {
    if (!available.functionBinaries) throw new Error("function media binaries are unavailable");
    assertAbsoluteBinary(available.functionBinaries.ffmpegPath);
    assertAbsoluteBinary(available.functionBinaries.ffprobePath);
    return { kind: "function", ...available.functionBinaries };
  }
  if (requested === "sandbox") {
    if (!available.sandboxRunner) throw new Error("sandbox media runner is unavailable");
    return { kind: "sandbox", ffmpegPath: "ffmpeg", ffprobePath: "ffprobe", runner: available.sandboxRunner };
  }
  throw new Error("MEDIA_RUNTIME must be local, function, or sandbox");
}

function assertAbsoluteBinary(value: string): void {
  if (!isAbsolute(value) || value.includes("\0")) throw new Error("media binary path must be absolute");
}
