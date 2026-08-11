import { randomUUID } from "node:crypto";
import { loadKey, seal, open, type Sealed } from "./aes-gcm";
import {
  type StoredSecret,
  type TokenVault,
  type VaultRef,
  VaultRefNotFoundError,
} from "./interface";

interface Record {
  sealed: Sealed;
  meta: StoredSecret;
}

/**
 * Ephemeral in-process vault backed by AES-256-GCM.
 * Session A ships this default so B can build against the TokenVault interface today;
 * the production Supabase-backed vault lands in a later gate.
 */
export function createInMemoryVault(keyHex: string): TokenVault {
  const key = loadKey(keyHex);
  const store = new Map<VaultRef, Record>();

  return {
    async put(secret) {
      const ref = randomUUID() as VaultRef;
      const now = new Date().toISOString();
      store.set(ref, {
        sealed: seal(key, secret),
        meta: { ref, createdAt: now, rotatedAt: null, version: 1 },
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
      };
      return { ...r.meta };
    },
    async revoke(ref) {
      store.delete(ref);
    },
  };
}
