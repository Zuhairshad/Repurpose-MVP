import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { WorkspaceId } from "@repurpose/contracts";
import type { DbConfig } from "./client";

/**
 * Workspace-scoped Supabase Storage handle.
 *
 * Every path is forced under `<workspaceId>/` so a bug in caller code cannot
 * write outside the workspace's prefix. `bucket` is passed through unchanged;
 * Session B picks bucket names in their storage layout doc.
 *
 * Uses the service-role client because the bucket policies in production are
 * expected to be locked to `service_role` only (matching the vault / audit
 * posture — RLS is enforced at the DB layer, not by anon storage tokens).
 */
export interface WorkspaceStorage {
  upload(
    bucket: string,
    path: string,
    body: Blob | ArrayBuffer | Uint8Array | string,
    opts?: { contentType?: string; upsert?: boolean; cacheControl?: string },
  ): Promise<{ path: string }>;
  download(bucket: string, path: string): Promise<Blob>;
  remove(bucket: string, paths: string[]): Promise<void>;
  createSignedUrl(bucket: string, path: string, expiresIn: number): Promise<string>;
  list(bucket: string, prefix?: string): Promise<Array<{ name: string; id: string | null }>>;
}

function scopedPath(workspaceId: WorkspaceId, path: string): string {
  if (path.startsWith("/")) path = path.slice(1);
  if (path.includes("..")) {
    throw new Error(`storage path must not contain "..": ${path}`);
  }
  return `${workspaceId}/${path}`;
}

/**
 * Build a WorkspaceStorage bound to the workspace prefix. Uses a service-role
 * client internally; callers must already have enforced workspace access
 * (same posture as createServiceClient — bypasses RLS, so callers layer app-
 * level authorization on top).
 */
export function createStorageClient(
  cfg: DbConfig,
  workspaceId: WorkspaceId,
): WorkspaceStorage {
  if (!cfg.serviceRoleKey) throw new Error("serviceRoleKey required for storage");
  const client: SupabaseClient = createClient(cfg.url, cfg.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return {
    async upload(bucket, path, body, opts) {
      const scoped = scopedPath(workspaceId, path);
      const { data, error } = await client.storage.from(bucket).upload(scoped, body as never, {
        contentType: opts?.contentType,
        upsert: opts?.upsert ?? false,
        cacheControl: opts?.cacheControl,
      });
      if (error || !data) {
        throw new Error(`storage upload failed: ${error?.message ?? "no data"}`);
      }
      return { path: data.path };
    },

    async download(bucket, path) {
      const scoped = scopedPath(workspaceId, path);
      const { data, error } = await client.storage.from(bucket).download(scoped);
      if (error || !data) {
        throw new Error(`storage download failed: ${error?.message ?? "no data"}`);
      }
      return data;
    },

    async remove(bucket, paths) {
      const scoped = paths.map((p) => scopedPath(workspaceId, p));
      const { error } = await client.storage.from(bucket).remove(scoped);
      if (error) throw new Error(`storage remove failed: ${error.message}`);
    },

    async createSignedUrl(bucket, path, expiresIn) {
      const scoped = scopedPath(workspaceId, path);
      const { data, error } = await client.storage
        .from(bucket)
        .createSignedUrl(scoped, expiresIn);
      if (error || !data) {
        throw new Error(`storage sign failed: ${error?.message ?? "no data"}`);
      }
      return data.signedUrl;
    },

    async list(bucket, prefix) {
      const scoped = prefix ? scopedPath(workspaceId, prefix) : `${workspaceId}/`;
      const { data, error } = await client.storage.from(bucket).list(scoped);
      if (error || !data) {
        throw new Error(`storage list failed: ${error?.message ?? "no data"}`);
      }
      return data.map((r) => ({ name: r.name, id: r.id }));
    },
  };
}
