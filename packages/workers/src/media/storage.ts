import { openAsBlob } from "node:fs";

import type { WorkspaceId } from "@repurpose/contracts";

export interface WorkspaceStorageLike {
  upload(
    bucket: string,
    path: string,
    body: Blob | ArrayBuffer | Uint8Array | string,
    options?: { contentType?: string; upsert?: boolean; cacheControl?: string },
  ): Promise<{ path: string }>;
  createSignedUrl(bucket: string, path: string, expiresIn: number): Promise<string>;
}

export interface MediaStorage {
  uploadFile(input: {
    workspaceId: WorkspaceId;
    storageKey: string;
    localPath: string;
    mimeType: string;
  }): Promise<void>;
  sign(input: {
    workspaceId: WorkspaceId;
    storageKey: string;
    ttlSeconds: number;
  }): Promise<{ url: string; expiresAt: string }>;
}

export function createMediaStorage(input: {
  bucket: string;
  forWorkspace(workspaceId: WorkspaceId): WorkspaceStorageLike;
  now?: () => Date;
}): MediaStorage {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(input.bucket)) {
    throw new Error("media storage bucket is invalid");
  }
  const now = input.now ?? (() => new Date());
  return {
    async uploadFile(request) {
      const key = validateStorageKey(request.storageKey);
      const blob = await openAsBlob(request.localPath, { type: request.mimeType });
      await input.forWorkspace(request.workspaceId).upload(input.bucket, key, blob, {
        contentType: request.mimeType,
        // Recipe-keyed paths are immutable and deterministic. Upsert makes a
        // concurrent replay recoverable without producing an orphaned object.
        upsert: true,
        cacheControl: "31536000",
      });
    },

    async sign(request) {
      const key = validateStorageKey(request.storageKey);
      if (!Number.isInteger(request.ttlSeconds) || request.ttlSeconds < 1 || request.ttlSeconds > 15 * 60) {
        throw new Error("media signed URL TTL must be between 1 and 900 seconds");
      }
      const url = await input.forWorkspace(request.workspaceId)
        .createSignedUrl(input.bucket, key, request.ttlSeconds);
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
        throw new Error("media storage returned an invalid signed URL");
      }
      return {
        url,
        expiresAt: new Date(now().getTime() + request.ttlSeconds * 1000).toISOString(),
      };
    },
  };
}

export function validateStorageKey(value: string): string {
  const normalized = value.replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.length > 512 ||
    normalized.includes("..") ||
    normalized.includes("\\") ||
    normalized.includes("\0") ||
    /^https?:/i.test(normalized) ||
    !normalized.startsWith("media/")
  ) {
    throw new Error("media storage key is invalid");
  }
  return normalized;
}
