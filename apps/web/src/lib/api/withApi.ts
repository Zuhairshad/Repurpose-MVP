import { NextResponse, type NextRequest } from "next/server";
import { AuthError } from "@repurpose/auth";
import { PublishBlockedError } from "@repurpose/config";
import { createLogger, type Logger } from "@repurpose/logging";
import {
  makeError,
  type ApiResult,
  type ErrorEnvelope,
} from "@repurpose/contracts";

export interface ApiCtx {
  requestId: string;
  logger: Logger;
}

export type ApiHandler<TRouteCtx, TResult> = (
  req: NextRequest,
  api: ApiCtx,
  route: TRouteCtx,
) => Promise<TResult> | TResult;

function statusFor(envelope: ErrorEnvelope): number {
  switch (envelope.code) {
    case "unauthorized":
      return 401;
    case "forbidden":
    case "publish_disabled":
    case "publish_not_allowlisted":
    case "quota_exceeded":
      return 403;
    case "not_found":
      return 404;
    case "validation_failed":
      return 400;
    case "conflict":
      return 409;
    case "rate_limited":
      return 429;
    case "not_implemented":
      return 501;
    default:
      return 500;
  }
}

function toEnvelope(err: unknown): ErrorEnvelope {
  if (err instanceof AuthError) return err.envelope;
  if (err instanceof PublishBlockedError) return err.envelope;
  return makeError("internal_error", "Internal error", {
    userMessage: "Something went wrong. Please try again.",
    retryable: true,
  });
}

export function withApi<TRouteCtx = unknown, TResult = unknown>(
  handler: ApiHandler<TRouteCtx, TResult>,
): (req: NextRequest, route: TRouteCtx) => Promise<NextResponse> {
  return async (req, route) => {
    const requestId = req.headers.get("x-request-id") ?? crypto.randomUUID();
    const logger = createLogger({
      requestId,
      path: new URL(req.url).pathname,
      method: req.method,
    });

    try {
      const data = await handler(req, { requestId, logger }, route);
      const body: ApiResult<TResult> = { ok: true, data };
      return NextResponse.json(body, {
        status: 200,
        headers: { "x-request-id": requestId },
      });
    } catch (err) {
      const envelope = toEnvelope(err);
      const status = statusFor(envelope);
      if (status >= 500) {
        logger.error("api.error", {
          code: envelope.code,
          status,
          err: err instanceof Error ? err.message : String(err),
        });
      } else {
        logger.warn("api.error", { code: envelope.code, status });
      }
      const body: ApiResult<never> = { ok: false, error: envelope };
      return NextResponse.json(body, {
        status,
        headers: { "x-request-id": requestId },
      });
    }
  };
}
