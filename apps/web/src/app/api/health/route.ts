import { spawn } from "node:child_process";
import { getPublishMode, loadEnv } from "@repurpose/config";
import {
  CONTRACTS_VERSION,
  type HealthResponse,
  type MediaRuntimeStatus,
} from "@repurpose/contracts";
import { withApi } from "@/lib/api/withApi";

export const dynamic = "force-dynamic";

export const GET = withApi<unknown, HealthResponse>(async () => {
  const env = loadEnv();
  return {
    status: "ok",
    version: env.APP_VERSION,
    publishMode: getPublishMode(),
    contractsVersion: CONTRACTS_VERSION,
    media: await probeMediaRuntime(),
  };
});

async function probeMediaRuntime(): Promise<HealthResponse["media"]> {
  // Non-local runtimes bundle ffmpeg elsewhere (function image, sandbox).
  const runtime = process.env.MEDIA_RUNTIME ?? (process.env.NODE_ENV === "production" ? null : "local");
  if (runtime !== "local") {
    return { ffmpeg: "unknown", ffprobe: "unknown" };
  }
  const [ffmpeg, ffprobe] = await Promise.all([
    probeBinary("ffmpeg"),
    probeBinary("ffprobe"),
  ]);
  return { ffmpeg, ffprobe };
}

function probeBinary(binary: "ffmpeg" | "ffprobe"): Promise<MediaRuntimeStatus> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (status: MediaRuntimeStatus) => {
      if (settled) return;
      settled = true;
      resolve(status);
    };
    try {
      const proc = spawn(binary, ["-version"], { stdio: "ignore" });
      proc.on("error", () => done("unavailable"));
      proc.on("exit", (code) => done(code === 0 ? "ok" : "unavailable"));
      const timeout = setTimeout(() => {
        proc.kill("SIGKILL");
        done("unavailable");
      }, 500);
      proc.on("exit", () => clearTimeout(timeout));
    } catch {
      done("unavailable");
    }
  });
}
