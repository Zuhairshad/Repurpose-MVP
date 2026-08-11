export type VaultRef = string & { readonly __brand: "VaultRef" };

export interface StoredSecret {
  ref: VaultRef;
  createdAt: string;
  rotatedAt: string | null;
  version: number;
}

export interface TokenVault {
  put(secret: string, meta?: { hint?: string }): Promise<StoredSecret>;
  get(ref: VaultRef): Promise<string>;
  rotate(ref: VaultRef, newSecret: string): Promise<StoredSecret>;
  revoke(ref: VaultRef): Promise<void>;
}

export class VaultRefNotFoundError extends Error {
  constructor(public readonly ref: VaultRef) {
    super(`Vault ref not found: ${ref}`);
    this.name = "VaultRefNotFoundError";
  }
}
