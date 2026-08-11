import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface DbConfig {
  url: string;
  anonKey?: string;
  serviceRoleKey?: string;
}

/** Anonymous client — for public routes only. */
export function createAnonClient(cfg: DbConfig): SupabaseClient {
  if (!cfg.anonKey) throw new Error("anonKey required");
  return createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * User-scoped client. `accessToken` is the Supabase user JWT with a `workspace_id`
 * claim; RLS uses it to enforce tenancy.
 */
export function createUserClient(cfg: DbConfig, accessToken: string): SupabaseClient {
  if (!cfg.anonKey) throw new Error("anonKey required");
  return createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/**
 * Service-role client. NEVER expose to the browser. Bypasses RLS — callers must
 * enforce authorization themselves via @repurpose/auth guards.
 */
export function createServiceClient(cfg: DbConfig): SupabaseClient {
  if (!cfg.serviceRoleKey) throw new Error("serviceRoleKey required");
  return createClient(cfg.url, cfg.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
