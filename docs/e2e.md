# Playwright E2E Tests

Sanbi has a narrow Playwright suite for protected app workflows. The suite uses Clerk's official Playwright helpers, a deterministic Postgres seed, and failure-only Playwright artifacts.

## Required Environment

Copy [the env template](../.env.e2e.example) to the ignored `.env.e2e` in each worktree. Use a local Postgres role with `CREATEDB` permission and matching database URLs. The local commands read the database URLs from the file and use port `5432` if the URLs omit it. Use this shape:

```sh
DATABASE_URL=postgresql://postgres:password@localhost:5432/sanbi_e2e
POSTGRES_URL=postgresql://postgres:password@localhost:5432/sanbi_e2e
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
E2E_CLERK_USER_EMAIL=e2e+clerk_test@example.com
E2E_CLERK_USER_ID=user_...
SANBI_E2E=1
```

Use Clerk test or development instance keys. Locally, `CLERK_PUBLISHABLE_KEY` defaults to `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`. The Clerk test user must exist, and its Clerk user ID must match `E2E_CLERK_USER_ID`.

CircleCI also needs these Clerk variables configured as project environment variables or context values. If they are absent, the `e2e_test` job validates the database schema push, then fails before the Playwright browser run with an explicit message so missing E2E coverage is not reported as a successful test run. The `verify_journeys` job fails with the same kind of message.

## Runtime Flags

These variables control how the E2E harness behaves:

| Variable | Context |
| --- | --- |
| `SANBI_E2E=1` | Required for all E2E database seeding and Playwright app startup. The seed refuses to run without it because it truncates Sanbi tables before rebuilding the deterministic test data. |
| `E2E_CLERK_USER_EMAIL` | Email address passed to Clerk's Playwright helper during the setup project. Prefer a dedicated Clerk test-mode address using the `+clerk_test` subaddress, for example `e2e+clerk_test@example.com`, so the suite does not depend on real email delivery. |
| `E2E_CLERK_USER_ID` | Clerk user ID inserted into the local E2E database as the seeded admin user. This must match the Clerk user behind `E2E_CLERK_USER_EMAIL`; otherwise authenticated pages will load with a Clerk session that has no matching Sanbi membership. |
| `E2E_PORT` | Optional fixed port. Managed runs use an available port by default and fail if a fixed port is occupied. `pnpm dev:e2e` defaults to `3100`. |
| `PLAYWRIGHT_BASE_URL` | Required on the command line for `pnpm test:e2e:reuse`. The managed runner sets it to the app it started. |
| `CI` | CircleCI sets this automatically. Playwright uses it to reject `test.only`, run with two retries, serialize workers, and keep CI reporting predictable. |

## Local run

```sh
pnpm test:e2e
pnpm test:e2e placeholder-home --project=unauthenticated-desktop-chromium
```

The runner creates a fresh database on your local Postgres instance, pushes the schema, starts Next on a loopback port, and passes the same database to Playwright's seed project. The `sanbi_e2e` database in the template does not need to exist for a managed run. The runner connects to the `postgres` maintenance database to create and drop its own `sanbi_e2e_<id>` database. It stops the app and drops that database on completion, including on Ctrl+C or SIGTERM.

Use separate worktrees for parallel runs. Each run gets its own port, database, report and browser state. Next still uses its development build directory within each worktree. Stop any other Next dev server in that checkout before running the suite there.

Each managed run retains its report, Next log and `run.json` under `.e2e-runs/<id>/`. The JSON records the commit, whether the checkout had uncommitted changes, the exit code and database cleanup. Treat local reports, logs and browser state as private.

If the runner reports a failed database drop, or it was force-killed before cleanup, wait for Postgres to be available and confirm the run has stopped. Drop only the disposable database named in that run's `run.json`. A passing Playwright report can still accompany a failed cleanup, so check the runner's exit code.

## Verify a feature in the real app

`pnpm verify:sanbi start` uses the same database, seed and sign-in setup as the suite, but keeps the app open. `pnpm verify:sanbi check <feature>` then drives a feature at desktop and 390 px mobile sizes and writes a report with screenshots. The [verify-sanbi skill](../.agents/skills/verify-sanbi/SKILL.md) has the full instructions. It proves a change while you work.

CircleCI also runs every mapped feature in the `verify_journeys` job, with `pnpm verify:sanbi check --all`. It is separate from the `e2e_test` job, which runs the Playwright suite in `tests/e2e`. The skill describes [what the job keeps and how to run it locally](../.agents/skills/verify-sanbi/SKILL.md#continuous-integration).

## Reuse an app for debugging

For this path, create the disposable database named in `.env.e2e` and use the same worktree for all commands.

```sh
pnpm db:e2e:push
pnpm dev:e2e
# In a second terminal, replace 3100 with E2E_PORT if set in .env.e2e
PLAYWRIGHT_BASE_URL=http://localhost:3100 pnpm test:e2e:reuse
```

Reuse checks that the running app identifies the same database before Playwright starts. The setup project truncates and reseeds that database. Restart the app after changing its env, and drop the manual database when you're done. Use `pnpm db:e2e:seed` to seed it without running browsers.

## Test Organization

The seed creates a placeholder `Stoneway` organization for the current `/` route and a separate `E2E Stoneway` organization for authenticated app workflows. The authenticated organization includes one admin membership for the Clerk test user, one future set, two sections, two songs, one tag, and one resource. The seed also creates `E2E Riverside`, a second organization with its own sets and songs that the Clerk test user does not belong to, so that tests can prove organizations stay separate. Stable IDs and display values live in `src/testUtils/e2e/fixtures.ts`.

`seedE2eDatabase({ role: "member" })` makes the Clerk test user a regular member instead of an admin. The [verify-sanbi journeys](../.agents/skills/verify-sanbi/features/README.md) use this to check permissions without a second Clerk account.

Playwright project names describe the test runner group:

- `setup-db`: seeds the database once before browser tests run.
- `setup-auth-chromium`: stores Clerk auth state for authenticated Chromium tests.
- `unauthenticated-desktop-chromium`: verifies signed-out desktop behavior, including the temporary `/` route.
- `unauthenticated-iphone-se-webkit`: verifies signed-out iPhone SE behavior, including the temporary `/` route.
- `authenticated-desktop-chromium`: runs signed-in desktop app workflow tests.
- `authenticated-mobile-chromium`: runs signed-in mobile viewport app workflow tests.

Project names do not need to match filenames. Spec files are mapped to projects by `testMatch` in `playwright.config.ts`: `db.setup.ts` seeds the database, `auth.setup.ts` creates the Clerk storage state, files ending in `.unauthenticated.spec.ts` run in both unauthenticated projects, and files ending in `.authenticated.spec.ts` run in both authenticated projects. Authenticated mobile coverage uses a Chromium mobile viewport because Clerk's CI sign-in handshake is not stable in WebKit storage-state setup. Organize spec files by product area or workflow, while keeping the suffix that maps to the right Playwright project. For example, use `tests/e2e/sets/set-detail.authenticated.spec.ts` for authenticated set detail coverage and `tests/e2e/songs/create-song.authenticated.spec.ts` for the create-song workflow.

## Artifacts

Playwright keeps traces, videos, and screenshots only for failures. Managed runs use the ignored `.e2e-runs` directory so that Playwright's cleanup of `test-results` during reuse or CI does not remove their evidence. CircleCI keeps its existing report and artifact paths.

## Coverage Strategy

Keep the always-on CI suite focused on workflows that are expensive or risky to verify below the browser level:

- Auth boundaries: signed-out users cannot see protected organization data, and signed-in users land in their seeded organization.
- Organization-scoped reads: pages render only data from the active organization and do not leak placeholder or unrelated seeded data.
- Critical happy-path mutations: create or edit the records users rely on most, such as songs, sets, set sections, resources, and tags.
- Navigation and responsive smoke coverage: each protected workflow should keep working on desktop Chromium and mobile Chromium when the layout changes.

Use unit or backend procedure tests instead of Playwright when the behavior is pure validation, authorization branching, conflict mapping, normalization, or data-access orchestration. Those tests are cheaper, faster, and can cover more edge cases without paying the browser startup cost.

Each new `.authenticated.spec.ts` runs in both authenticated Playwright projects, and each `.unauthenticated.spec.ts` runs in both unauthenticated projects. In CI, those projects run with one worker and two retries, so broad E2E backfills should be added deliberately. Prefer a small smoke suite on every PR, then backfill high-value workflows as features change or as regressions are found. If the suite grows enough to slow PR feedback, split broader coverage into a scheduled or manually triggered job before adding more browsers or exhaustive permutations to the default workflow.

Avoid E2E tests that create Clerk users, send invitations, send real email/SMS, exercise live third-party billing, or depend on production credentials. The current harness signs in one dedicated Clerk test user during setup, stores that browser state, and reuses the seeded local database for app data. That keeps Clerk usage and CI runtime predictable while still covering the Sanbi workflows users experience.
