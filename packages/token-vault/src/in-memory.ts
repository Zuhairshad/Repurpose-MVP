import { randomUUID } from "node:crypto";
import { loadKey, seal, open, type Sealed } from "./aes-gcm";
import {
  type PutOptions,
  type StoredSecret,
  type TokenVault,
  type VaultRef,
  VaultRefNotFoundError,
  VaultRefreshLockBusyError,
} from "./interface";

interface Record {
  sealed: Sealed;
  meta: StoredSecret;
}

/**
 * Ephemeral in-process vault backed by AES-256-GCM. Used for unit tests only.
 * Production callers must use the Supabase-backed vault from ./supabase.ts.
 */
export function createInMemoryVault(
  keyHex: string,
  keyVersion = 1,
): TokenVault {
  const key = loadKey(keyHex);
  const store = new Map<VaultRef, Record>();
  const locks = new Set<VaultRef>();

  return {
    async put(secret, opts: PutOptions) {
      const ref = randomUUID() as VaultRef;
      const now = new Date().toISOString();
      store.set(ref, {
        sealed: seal(key, secret),
        meta: {
          ref,
          workspaceId: opts.workspaceId,
          createdAt: now,
          rotatedAt: null,
          version: 1,
          keyVersion,
        },
      });
      return { ...store.get(ref)!.meta };
    },
    async get(ref) {
      const r = store.get(ref);
      if (!r) throw new VaultRefNotFoundError(ref);
      return open(key, r.sealed);
    },
    async rotate(ref, newSecret) {
      const r = store.get(ref);
      if (!r) throw new VaultRefNotFoundError(ref);
      r.sealed = seal(key, newSecret);
      r.meta = {
        ...r.meta,
        rotatedAt: new Date().toISOString(),
        version: r.meta.version + 1,
        keyVersion,
      };
      return { ...r.meta };
    },
    async revoke(ref) {
      store.delete(ref);
    },
    async withRefreshLock(ref, fn) {
      if (locks.has(ref)) throw new VaultRefreshLockBusyError(ref);
      locks.add(ref);
      try {
        return await fn();
      } finally {
        locks.delete(ref);
      }
    },
  };
}
