import { randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import type { AnyJobRequest, JobForwarder } from "@repurpose/workers";

export function hasValidCronCredential(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const authorization = req.headers.get("authorization");
  if (!secret || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function createInternalJobForwarder(): JobForwarder {
  const secret = process.env.CRON_SECRET;
  const appUrl = process.env.APP_URL;
  if (!secret) throw new Error("CRON_SECRET is required");
  if (!appUrl) throw new Error("APP_URL is required");

  const origin = new URL(appUrl);
  if (origin.username || origin.password) throw new Error("APP_URL must not contain credentials");
  const loopback = origin.hostname === "localhost" ||
    origin.hostname === "127.0.0.1" ||
    origin.hostname === "[::1]";
  if (origin.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && loopback)) {
    throw new Error("APP_URL must use HTTPS outside local development");
  }

  return async (request: AnyJobRequest): Promise<void> => {
    const url = new URL(`/api/queue/${encodeURIComponent(request.name)}`, origin);
    const requestId = randomUUID();
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: `Bearer ${secret}`,
        "content-type": "application/json",
        "x-request-id": requestId,
      },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(55_000),
    });
    if (!response.ok) {
      // Never include response text: worker/provider responses may contain
      // operational detail that must not enter an outbox error or cron log.
      throw new Error(
        `internal worker returned HTTP ${response.status} (request_id=${requestId})`,
      );
    }
  };
}
