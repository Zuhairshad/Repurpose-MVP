import type { HttpClient } from "@repurpose/config";
import { META_GRAPH_BASE, META_GRAPH_VERSION, graphGet } from "./http";

/**
 * Discovery calls Meta hands back after OAuth completes. These populate
 * `DiscoveredIdentity[]` for the provider adapter and drive the "pick an
 * Instagram business account" UX on the app side.
 */

export interface MetaUser {
  id: string;
  name: string | null;
}

export interface MetaPermissionEntry {
  permission: string;
  status: "granted" | "declined" | "expired";
}

export interface MetaPage {
  id: string;
  name: string;
  access_token: string;
  category?: string | null;
  tasks?: readonly string[];
  instagram_business_account?: { id: string } | null;
}

export interface MetaInstagramBusinessAccount {
  id: string;
  username: string;
  name?: string | null;
  profile_picture_url?: string | null;
}

export async function fetchMe(
  http: HttpClient,
  accessToken: string,
): Promise<MetaUser> {
  const url = new URL(`${META_GRAPH_BASE}/${META_GRAPH_VERSION}/me`);
  url.searchParams.set("fields", "id,name");
  url.searchParams.set("access_token", accessToken);
  return graphGet<MetaUser>(http, url);
}

/**
 * Fetch the actually-granted permissions after callback. Users can decline
 * individual scopes in the consent dialog, so we ALWAYS re-read /me/permissions
 * before advertising a capability.
 */
export async function fetchGrantedPermissions(
  http: HttpClient,
  accessToken: string,
): Promise<readonly string[]> {
  const url = new URL(`${META_GRAPH_BASE}/${META_GRAPH_VERSION}/me/permissions`);
  url.searchParams.set("access_token", accessToken);
  const res = await graphGet<{ data: readonly MetaPermissionEntry[] }>(http, url);
  return res.data.filter((p) => p.status === "granted").map((p) => p.permission);
}

/**
 * List all Pages the user administers, plus their linked Instagram Business
 * accounts. `access_token` on each Page is the page-scoped token needed to
 * publish; the caller stores it in the vault under a distinct ref.
 */
export async function fetchPagesWithInstagram(
  http: HttpClient,
  accessToken: string,
): Promise<readonly MetaPage[]> {
  const url = new URL(`${META_GRAPH_BASE}/${META_GRAPH_VERSION}/me/accounts`);
  url.searchParams.set(
    "fields",
    "id,name,access_token,category,tasks,instagram_business_account",
  );
  url.searchParams.set("access_token", accessToken);
  const res = await graphGet<{ data: readonly MetaPage[] }>(http, url);
  return res.data;
}

export async function fetchInstagramBusinessAccount(
  http: HttpClient,
  igBusinessAccountId: string,
  pageAccessToken: string,
): Promise<MetaInstagramBusinessAccount> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(igBusinessAccountId)}`,
  );
  url.searchParams.set("fields", "id,username,name,profile_picture_url");
  url.searchParams.set("access_token", pageAccessToken);
  return graphGet<MetaInstagramBusinessAccount>(http, url);
}
