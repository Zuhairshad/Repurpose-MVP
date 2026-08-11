# Ownership & Coordination

Three parallel sessions collaborate on this repo. This document is the source of truth for who edits what.

## Branches and worktrees

| Session | Branch | Purpose |
|---|---|---|
| A | `main` | Bootstrap, contracts, DB schema, auth, config, integration, release |
| B | `agent/platform` | Provider adapters, OAuth, webhooks, workers, scheduler |
| C | `agent/product` | Design system, application UI, mocks, browser tests |

Each branch has its own git worktree so agents never edit the same checkout. The two agent worktrees are nested under `.worktrees/` in the main checkout:

- `/Users/shad/Repurpose MVP/`                     (main)
- `/Users/shad/Repurpose MVP/.worktrees/platform/` (agent/platform)
- `/Users/shad/Repurpose MVP/.worktrees/product/`  (agent/product)

`.worktrees/` is gitignored. The metadata lives in `.git/worktrees/` and is shared across all three checkouts.

## Ownership manifest

### Session A only

- `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.nvmrc`, `.editorconfig`, `.gitignore`
- `vercel.ts`, `.github/`, `supabase/`
- `packages/contracts/`, `packages/config/`, `packages/auth/`, `packages/db/`, `packages/token-vault/`, `packages/logging/`
- `docs/`
- Final merges into `main`

### Session B only

- `packages/providers/`, `packages/workers/`
- `apps/web/src/app/api/oauth/**`
- `apps/web/src/app/api/webhooks/**`
- `apps/web/src/app/api/queue/**`
- `apps/web/src/app/api/cron/**`
- Provider fixtures under `packages/providers/__fixtures__/`

### Session C only

- `packages/ui/`
- `apps/web/src/app/(app)/**`, `apps/web/src/app/(marketing)/**`, `apps/web/src/app/auth/**`
- `apps/web/src/components/**`
- Playwright + visual tests under `apps/web/e2e/`

### Shared but only Session A merges

- Sessions B and C never merge their own branches into `main`.
- Session B and C never edit files listed under Session A ownership. They open a change request instead.

## Request / response protocol

Live coordination happens on the shared board:

```
$GIT_COMMON_DIR/coordination/
  status/session-{a,b,c}.md   # each session writes only its own
  requests/YYYYMMDD-HHMM-<role>-<slug>.md
  responses/                  # A's decisions
  integration-queue.md        # branches asking to merge
  locks/                      # short-lived (<30 min) advisory locks
```

Requests must include:

1. Reason
2. Exact proposed type / schema / dependency / config change
3. Consumers
4. Compatibility impact
5. Tests needed
6. Whether work can continue on the branch against a local adapter/mock

Session A responds by implementing on `main` (or rejecting) and dropping a matching file in `responses/`. B and C then `git merge origin/main` into their branch.

## Cadence

- Read the board at the start of every work session.
- Read again before touching any shared assumption.
- Update your own status after every meaningful commit.
- Never edit another session's status, request, or response file.

## PROJECT_STATE convention

When Session A reports overall progress it uses four labels:

- **implemented** — code exists and passes tests
- **mocked** — types/fixtures exist; behavior not real yet
- **verified** — implemented + exercised end-to-end
- **blocked** — waiting on a coordination request
