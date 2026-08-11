import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadEnv } from "@repurpose/config";
import { createServiceClient, createUserClient } from "@repurpose/db";

function dbConfig() {
  const env = loadEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is required");
  }
  return {
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

/**
 * Extract the Supabase user access token from `Authorization: Bearer <jwt>`.
 * Returns null if no bearer token is present.
 */
export function userClientFromRequest(req: NextRequest): SupabaseClient | null {
  const header = req.headers.get("authorization");
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice("bearer ".length).trim();
  if (!token) return null;
  return createUserClient(dbConfig(), token);
}

export function serviceClient(): SupabaseClient {
  return createServiceClient(dbConfig());
}
