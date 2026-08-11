import type { HttpClient } from "@repurpose/config";
import { META_GRAPH_BASE, META_GRAPH_VERSION, graphGet } from "./http";

/**
 * Instagram source listing. Uses the IG Graph `/{ig-user-id}/media` endpoint —
 * paged, cursor-based, no ordering guarantees beyond newest-first. We store
 * the cursor + a checkpoint timestamp in `ingest_cursors` (migration 0005) so
 * gap-fill polls can resume where they left off.
 *
 * Only media the connected account OWNS is reachable via this endpoint —
 * the API deliberately does not expose other users' posts.
 */

export interface MetaMediaListItem {
  id: string;
  media_type: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";
  media_url?: string;
  permalink?: string;
  caption?: string | null;
  timestamp?: string;
  thumbnail_url?: string;
}

export interface MetaMediaListPage {
  data: readonly MetaMediaListItem[];
  paging?: {
    cursors?: { before?: string; after?: string };
    next?: string;
  };
}

export interface MetaMediaDetail extends MetaMediaListItem {
  username?: string;
  is_shared_to_feed?: boolean;
}

const MEDIA_FIELDS = "id,media_type,media_url,permalink,caption,timestamp,thumbnail_url";
const MEDIA_DETAIL_FIELDS = `${MEDIA_FIELDS},username,is_shared_to_feed`;

export async function listUserMedia(input: {
  http: HttpClient;
  igUserId: string;
  accessToken: string;
  after?: string | null;
  limit?: number;
}): Promise<MetaMediaListPage> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.igUserId)}/media`,
  );
  url.searchParams.set("fields", MEDIA_FIELDS);
  url.searchParams.set("access_token", input.accessToken);
  url.searchParams.set("limit", String(input.limit ?? 25));
  if (input.after) url.searchParams.set("after", input.after);
  return graphGet<MetaMediaListPage>(input.http, url);
}

/**
 * Meta hands out `media_url` values that expire within minutes. Callers MUST
 * fetch fresh right before download; never persist a media_url.
 */
export async function fetchMediaDetail(input: {
  http: HttpClient;
  mediaId: string;
  accessToken: string;
}): Promise<MetaMediaDetail> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.mediaId)}`,
  );
  url.searchParams.set("fields", MEDIA_DETAIL_FIELDS);
  url.searchParams.set("access_token", input.accessToken);
  return graphGet<MetaMediaDetail>(input.http, url);
}
