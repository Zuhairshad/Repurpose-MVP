export type ErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "validation_failed"
  | "conflict"
  | "rate_limited"
  | "provider_error"
  | "connection_needs_reauth"
  | "publish_disabled"
  | "publish_not_allowlisted"
  | "quota_exceeded"
  | "internal_error"
  | "not_implemented";

export interface ErrorEnvelope {
  code: ErrorCode;
  message: string;
  userMessage: string;
  retryable: boolean;
  providerHint: string | null;
  fields?: Readonly<Record<string, string>>;
}

export function makeError(
  code: ErrorCode,
  message: string,
  init: Partial<Omit<ErrorEnvelope, "code" | "message">> = {},
): ErrorEnvelope {
  return {
    code,
    message,
    userMessage: init.userMessage ?? message,
    retryable: init.retryable ?? false,
    providerHint: init.providerHint ?? null,
    fields: init.fields,
  };
}
