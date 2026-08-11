import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProviderId, UserId, WorkspaceId } from "@repurpose/contracts";
import {
  OAuthStateExpiredError,
  OAuthStateNotFoundError,
  OAuthStateReusedError,
  type OAuthStore,
  type OAuthTransaction,
} from "../core/oauth-state";

/**
 * Postgres-backed `OAuthStore` reading migration 0005's `oauth_transactions`.
 *
 * Callers pass a service-role Supabase client — RLS on this table restricts
 * writes to the transaction's workspace, but OAuth start runs before the
 * user's session cookies are settled on the callback host, so we use service
 * role and enforce session identity in the route handler + provider adapter.
 *
 * `consume()` is a single-round-trip UPDATE that atomically claims the row.
 * A concurrent second consume gets zero rows back and throws `OAuthStateReusedError`.
 */
export interface PostgresOAuthStoreConfig {
  client: SupabaseClient;
  now?: () => Date;
}

interface Row {
  state: string;
  workspace_id: string;
  user_id: string;
  provider: ProviderId;
  code_verifier: string;
  redirect_uri: string;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
}

interface ExistingRow {
  consumed_at: string | null;
  expires_at: string;
}

const TABLE = "oauth_transactions";

export function createPostgresOAuthStore(cfg: PostgresOAuthStoreConfig): OAuthStore {
  const now = cfg.now ?? (() => new Date());
  const db = cfg.client;

  return {
    async put(tx) {
      const { error } = await db.from(TABLE).insert({
        state: tx.state,
        workspace_id: tx.workspaceId,
        user_id: tx.userId,
        provider: tx.provider,
        code_verifier: tx.codeVerifier,
        redirect_uri: tx.redirectUri,
        expires_at: tx.expiresAt,
      });
      if (error) throw new Error(`oauth_transactions.put failed: ${error.message}`);
    },

    async consume(state) {
      // Atomic claim: only unconsumed rows can be updated. The returning row
      // tells us whether we won the race.
      const consumedAt = now().toISOString();
      const { data, error } = await db
        .from(TABLE)
        .update({ consumed_at: consumedAt })
        .eq("state", state)
        .is("consumed_at", null)
        .select("*")
        .maybeSingle();

      if (error) throw new Error(`oauth_transactions.consume failed: ${error.message}`);

      if (!data) {
        // Either the row does not exist or it was already consumed. Report
        // expiry ahead of reuse so a replay of an expired-and-consumed state
        // does not leak whether it was ever consumed.
        const { data: existing, error: readErr } = await db
          .from(TABLE)
          .select("consumed_at, expires_at")
          .eq("state", state)
          .maybeSingle();
        if (readErr) throw new Error(`oauth_transactions.read failed: ${readErr.message}`);
        if (!existing) throw new OAuthStateNotFoundError(state);
        const existingRow = existing as ExistingRow;
        if (Date.parse(existingRow.expires_at) < now().getTime()) {
          throw new OAuthStateExpiredError(state);
        }
        throw new OAuthStateReusedError(state);
      }

      const row = data as Row;
      if (Date.parse(row.expires_at) < now().getTime()) {
        throw new OAuthStateExpiredError(state);
      }

      const result: OAuthTransaction = {
        state: row.state,
        workspaceId: row.workspace_id as WorkspaceId,
        userId: row.user_id as UserId,
        provider: row.provider,
        codeVerifier: row.code_verifier,
        redirectUri: row.redirect_uri,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        consumedAt: row.consumed_at,
      };
      return result;
    },
  };
}
