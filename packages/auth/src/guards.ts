import type { SessionIdentity, Role } from "@repurpose/contracts";
import { hasAtLeastRole, makeError } from "@repurpose/contracts";

export class AuthError extends Error {
  constructor(public readonly envelope: ReturnType<typeof makeError>) {
    super(envelope.message);
    this.name = "AuthError";
  }
}

export function requireIdentity(identity: SessionIdentity | null): SessionIdentity {
  if (!identity) {
    throw new AuthError(
      makeError("unauthorized", "No active session", {
        userMessage: "Please sign in to continue.",
      }),
    );
  }
  return identity;
}

export function requireRole(identity: SessionIdentity, min: Role): SessionIdentity {
  if (!hasAtLeastRole(identity.role, min)) {
    throw new AuthError(
      makeError("forbidden", `Requires role >= ${min}`, {
        userMessage: "You do not have permission for this action.",
      }),
    );
  }
  return identity;
}
