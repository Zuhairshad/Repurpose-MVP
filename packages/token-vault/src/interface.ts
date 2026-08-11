export type VaultRef = string & { readonly __brand: "VaultRef" };

export interface StoredSecret {
  ref: VaultRef;
  workspaceId: string;
  createdAt: string;
  rotatedAt: string | null;
  version: number;
  keyVersion: number;
}

export interface PutOptions {
  workspaceId: string;
  hint?: string;
}

export interface TokenVault {
  put(secret: string, opts: PutOptions): Promise<StoredSecret>;
  get(ref: VaultRef): Promise<string>;
  rotate(ref: VaultRef, newSecret: string): Promise<StoredSecret>;
  revoke(ref: VaultRef): Promise<void>;
  withRefreshLock<T>(ref: VaultRef, fn: () => Promise<T>): Promise<T>;
}

export class VaultRefNotFoundError extends Error {
  constructor(public readonly ref: VaultRef) {
    super(`Vault ref not found: ${ref}`);
    this.name = "VaultRefNotFoundError";
  }
}

export class VaultRefreshLockBusyError extends Error {
  constructor(public readonly ref: VaultRef) {
    super(`Vault ref refresh lock busy: ${ref}`);
    this.name = "VaultRefreshLockBusyError";
  }
}
