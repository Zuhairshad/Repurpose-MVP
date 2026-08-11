import type { ProviderId } from "./providers";
import type { WorkspaceId } from "./auth";

export type ConnectedAccountId = string & { readonly __brand: "ConnectedAccountId" };

export type ConnectionStatus = "active" | "needs_reauth" | "revoked" | "expired";

export interface ConnectedAccount {
  id: ConnectedAccountId;
  workspaceId: WorkspaceId;
  provider: ProviderId;
  externalId: string;
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  scopes: readonly string[];
  status: ConnectionStatus;
  expiresAt: string | null;
  needsReauth: boolean;
  lastVerifiedAt: string | null;
  createdAt: string;
}
