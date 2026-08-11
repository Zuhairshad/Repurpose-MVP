import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadKey, open, seal } from "./aes-gcm";
import {
  type PutOptions,
  type StoredSecret,
  type TokenVault,
  type VaultRef,
  VaultRefNotFoundError,
  VaultRefreshLockBusyError,
} from "./interface";

interface Row {
  id: string;
  workspace_id: string;
  ref: string;
  key_version: number;
  iv: string;
  tag: string;
  ciphertext: string;
  hint: string | null;
  created_at: string;
  rotated_at: string | null;
}

function rowToMeta(row: Row, version: number): StoredSecret {
  return {
    ref: row.ref as VaultRef,
    workspaceId: row.workspace_id,
    createdAt: row.created_at,
    rotatedAt: row.rotated_at,
    version,
    keyVersion: row.key_version,
  };
}

async function latestForRef(
  service: SupabaseClient,
  ref: VaultRef,
): Promise<{ row: Row; version: number } | null> {
  const { data, error } = await service
    .from("secret_material")
    .select("*")
    .eq("ref", ref)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`secret_material read failed: ${error.message}`);
  if (!data || data.length === 0) return null;
  return { row: data[0] as Row, version: data.length };
}

export interface SupabaseVaultOptions {
  service: SupabaseClient;
  keyHex: string;
  keyVersion: number;
}

/**
 * Supabase-backed vault. Rows in `secret_material` are append-only: put()
 * inserts version 1, rotate() inserts a new row and marks the previous row's
 * rotated_at. get() returns the plaintext from the latest row for a ref.
 *
 * `keyVersion` is written on every seal so multi-key deployments can decrypt
 * old rows. All access uses the service-role client — see 0004_secret_material.sql.
 */
export function createSupabaseVault(opts: SupabaseVaultOptions): TokenVault {
  const key = loadKey(opts.keyHex);
  const { service, keyVersion } = opts;

  return {
    async put(secret, options: PutOptions) {
      const ref = randomUUID() as VaultRef;
      const sealed = seal(key, secret);
      const { data, error } = await service
        .from("secret_material")
        .insert({
          workspace_id: options.workspaceId,
          ref,
          key_version: keyVersion,
          iv: sealed.iv,
          tag: sealed.tag,
          ciphertext: sealed.ciphertext,
          hint: options.hint ?? null,
        })
        .select("*")
        .single();
      if (error || !data) {
        throw new Error(`secret_material insert failed: ${error?.message ?? "no row"}`);
      }
      return rowToMeta(data as Row, 1);
    },

    async get(ref) {
      const latest = await latestForRef(service, ref);
      if (!latest) throw new VaultRefNotFoundError(ref);
      const { row } = latest;
      return open(key, { iv: row.iv, tag: row.tag, ciphertext: row.ciphertext });
    },

    async rotate(ref, newSecret) {
      const latest = await latestForRef(service, ref);
      if (!latest) throw new VaultRefNotFoundError(ref);
      const now = new Date().toISOString();
      const sealed = seal(key, newSecret);

      const insert = await service
        .from("secret_material")
        .insert({
          workspace_id: latest.row.workspace_id,
          ref,
          key_version: keyVersion,
          iv: sealed.iv,
          tag: sealed.tag,
          ciphertext: sealed.ciphertext,
          hint: latest.row.hint,
        })
        .select("*")
        .single();
      if (insert.error || !insert.data) {
        throw new Error(
          `secret_material rotate insert failed: ${insert.error?.message ?? "no row"}`,
        );
      }

      const stamp = await service
        .from("secret_material")
        .update({ rotated_at: now })
        .eq("id", latest.row.id);
      if (stamp.error) {
        throw new Error(`secret_material rotate stamp failed: ${stamp.error.message}`);
      }

      const meta = rowToMeta(insert.data as Row, latest.version + 1);
      return { ...meta, rotatedAt: (insert.data as Row).created_at };
    },

    async revoke(ref) {
      const { error } = await service
        .from("secret_material")
        .delete()
        .eq("ref", ref);
      if (error) throw new Error(`secret_material delete failed: ${error.message}`);
    },

    async withRefreshLock(ref, fn) {
      const acquired = await service.rpc("try_lock_vault_ref", { p_ref: ref });
      if (acquired.error) {
        throw new Error(`try_lock_vault_ref failed: ${acquired.error.message}`);
      }
      if (acquired.data !== true) {
        throw new VaultRefreshLockBusyError(ref);
      }
      try {
        return await fn();
      } finally {
        const released = await service.rpc("unlock_vault_ref", { p_ref: ref });
        if (released.error) {
          throw new Error(`unlock_vault_ref failed: ${released.error.message}`);
        }
      }
    },
  };
}
