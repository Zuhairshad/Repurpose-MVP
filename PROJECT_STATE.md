# Project State

Last updated: 2026-08-12 by the integration owner on `main`.

## Integration record

- Pre-integration SHA/tag: `ada6ff298f53e35a82797b2cb06ba38b19099728` / `pre-integration-20260811-ada6ff2`.
- Platform branch: `agent/platform` at `7958492fa26eb5cd0664f0cf1e3e8dbbe5fa3cd3`, merged by `9f95f78ecac3b417532a03a9c38bce2f1c2eaeaf`.
- Product branch: `agent/product` at `f76588a3e5a996bc69401e53afa47b749572889b`, merged by `1dc708ed756e52aee1998965fd8ca24a11d2a211`.
- Both merges were non-fast-forward and completed without textual conflicts.
- Integration fix: `3c053283a53105a9632cfad5e6a4108e45841cde`.

## Publishing mode

**verified — disabled.** The default and CI mode are `disabled`; `/api/health` returned `publishMode: "disabled"`. No live or sandbox publishing was enabled during integration.

## Implemented

- **implemented — foundation:** Next.js App Router web app, shared contracts v1, Supabase auth/data helpers, encrypted token vault, audit/config packages, five ordered SQL migrations, health/admin routes, and Vercel cron declarations.
- **implemented — platform code:** Meta and TikTok provider adapters, OAuth/webhook endpoints, deterministic provider fixtures, worker state/retry/idempotency primitives, source/workflow/publication/media job handlers, authenticated internal queue ingress, and Postgres outbox/cron adapters.
- **implemented — product UI:** responsive auth, onboarding, overview, workflows, content, connections, calendar, clips, templates, activity, settings, and server-authorized admin surfaces behind a common `ProductDataClient` boundary.
- **implemented — integration safety:** server-only `PRODUCT_DATA_SOURCE=api|mock` validation defaults to API, rejects mock mode in production, and participates in the Turbo cache key. Cron and queue ingress reject missing credentials, including the connection-refresh placeholder.
- **implemented — Phase 1 product shell:** warm coral design tokens, responsive navigation sections, usage availability banner, backup entry surfaces, clip source selection from the typed product client, media-runtime health reporting, workspace-scoped revoke updates, and a central worker publish gate.

## Mocked

- **mocked — product read models:** deterministic development data implements the frontend-only `ProductDataClient`. Shared product read-model/mutation contracts and `/api/product/**` handlers have not landed, so API mode intentionally renders an unavailable state.
- **mocked — product actions:** many UI buttons/forms are interaction prototypes and do not persist workflows, content edits, schedules, clips, templates, settings, or connection actions.
- **mocked — provider execution:** provider HTTP fixtures and unit/contract behavior are implemented, but no real provider sandbox account was exercised during integration.

## Verified locally

- **verified — install:** `CI=1 pnpm install --frozen-lockfile` completed with the lockfile unchanged.
- **verified — compile:** forced monorepo typecheck completed 19/19 tasks; forced production build completed 10/10 packages on Next.js 15.5.23.
- **verified — automated tests:** forced monorepo tests completed 19/19 tasks. Provider tests completed 94 cases; workers completed 105 passes with one Supabase-gated skip; web integration/product logic completed 7/7.
- **verified — handoff checks:** provider tests completed 79 cases, workers completed 107 cases with one Supabase-gated skip, web tests completed 9/9, and the new token-vault tests completed 3/3. The config suite has one sandbox-only `EPERM` failure in its localhost HTTP-body-cap test.
- **verified — Phase 1 build:** web production build completed successfully with `/backups/new`; sequential web typecheck passed after Next generated `.next/types`.
- **verified — publishing guard:** `scripts/lint-publish-gate.ts` scanned 35 provider files cleanly, and a production build requested with `PRODUCT_DATA_SOURCE=mock` failed closed during page-data collection.
- **verified — HTTP smoke:** 28 product/auth routes returned HTTP 200 in deterministic development mode; `/api/health` returned healthy/disabled/v1; unauthenticated OAuth, cron, and queue probes failed closed or redirected only to `/connections` with a constrained error code.

## Blocked or not verified

- **blocked — database/runtime contract:** migrations stop at `0005`, while merged workers reference schema that does not exist yet: publication media/container bindings, media asset variants, workflow trigger claims, and RPCs for scheduled trigger enqueue, source ingest, verified webhook delivery/follow-up, publication creation/outbox, and media-transform completion. Generated Supabase types are still `Database = unknown`. Production automation must remain off.
- **blocked — product/backend seam:** the backend does not expose the product read models or mutation endpoints expected by the UI. Successful provider work therefore cannot yet populate the product calendar/history through a production client.
- **blocked — production fixture exclusion:** mock activation fails closed in production, but fixture strings and several hard-coded prototype identities are still present in generated production chunks. A build-time development-fixture boundary and real read-model inputs are required before production release.
- **blocked — database integration evidence:** the Supabase CLI is not installed and the local Docker daemon is not running. RLS/IDOR/vault tests that require a real Supabase project were skipped; the CI `supabase-integration` job is the exact next check.
- **blocked — lint/tooling:** nine package lint scripts are placeholders; the web `next lint` command opens Next's first-run ESLint prompt because no ESLint configuration is committed. Contracts and UI test scripts are also placeholders.
- **blocked — browser/accessibility evidence:** no browser was connected to the available browser service, and the repository has no Playwright, axe, screenshot configuration, or baselines. Responsive screenshots, console/network inspection, keyboard/focus review, and WCAG automation are not verified.
- **blocked — local browser server:** sandboxed port binding/curl verification was unavailable (`EPERM`/`EADDRINUSE`), so no new screenshot or browser evidence was recorded for this handoff.
- **blocked — production operations:** connection refresh remains an authenticated HTTP 501 placeholder; production media runtime/binary bindings, distributed rate limiting, durable ambiguous-publish intent, and remaining atomic worker RPCs are not implemented.
- **blocked — external providers:** Supabase project credentials, Vercel environment provisioning, Meta App Review/Advanced Access, TikTok Content Posting audit and URL verification, allowlisted sandbox identities, and explicit sandbox approval are absent.

## Release decision

**INTEGRATED_WITH_BLOCKERS.** The branches are integrated and the local compile/unit/HTTP safety checks are green, but this revision is not deployable for real publishing or production product use. Keep `PUBLISH_MODE=disabled` until every blocker above has evidence-backed closure.
