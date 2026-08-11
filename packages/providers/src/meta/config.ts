/**
 * Meta app credentials. Read out of process env by the route wiring, then
 * passed explicitly to `createMetaProvider()`. Adapters never read env
 * themselves — keeps them injectable and unit-testable.
 *
 * TODO(A): once these stabilize, add to `packages/config/src/env.ts`'s
 * `CoreSchema`. Filed as informal follow-up in `status/session-b.md`.
 */
export interface MetaAppConfig {
  appId: string;
  appSecret: string;
  /** Full callback URL registered on the FB app (exact match, no wildcards). */
  redirectUri: string;
}

/**
 * Default scope set for Facebook Login for Business + Instagram Business
 * publishing. `pages_show_list` and `pages_read_engagement` are required for
 * Page discovery; `instagram_content_publish` gates the publishing endpoints.
 *
 * These scopes need Advanced Access review before publishing on behalf of
 * users outside the dev role. Sandbox/dev accounts don't need review.
 */
export const META_DEFAULT_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
  "business_management",
] as const;

export type MetaScope = (typeof META_DEFAULT_SCOPES)[number] | string;
