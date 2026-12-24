---
name: verify-sanbi
description: Prove that a Sanbi feature works in the real app, at desktop and 390 px mobile sizes, with screenshots, console and network errors, and a report. Use after changing Sanbi's UI, API or data code, when asked to verify, check, run or screenshot Sanbi, or to reproduce a bug in the running app.
---

# Verify Sanbi

Sanbi is a Next.js web app for planning sets of songs. This skill starts a private copy of the app, drives it as a signed-in user, and records what was and was not proved.

Run every command from the root of the worktree you changed.

## Launch

1. Check the setup. A new worktree needs both of these.
   - `pnpm install --frozen-lockfile`
   - `.env.e2e`. Copy it from the main checkout, which is the first line of `git worktree list`. Never print, commit or paste its contents. If no checkout has one, follow [docs/e2e.md](../../../docs/e2e.md).
2. Start the app and leave the command running in the background.

   ```sh
   pnpm verify:sanbi start
   ```

   It creates a new local database, picks a free port, starts Next, seeds the data, and signs in the Clerk test user. It is ready when it prints `Ready: http://localhost:<port>`, usually within 30 seconds. The Postgres `NOTICE` blocks it prints first, such as `truncate cascades`, are harmless.

It runs code from the worktree with hot reload, so there is no need to restart after most edits. Restart after changing the database schema, env, or `next.config.mjs`.

Each worktree can run one app, and several worktrees can run at once. Stop any other `next dev` in the same worktree first, because Next allows only one.

## Doctor

```sh
pnpm verify:sanbi doctor
```

Run this after starting, and whenever something looks wrong. It changes no app data. It checks the env file, Postgres, Chromium, that the app is the one this worktree started and is using its own database, that it was started from the current commit, and that the saved sign-in still works. Each `FAIL` line says what to do. Do not drive the app until every line is `ok`.

A new commit after launch fails the commit check. Restart so that the evidence matches the code.

## Drive

Start with the [feature map](features/README.md). Read the file for the feature you are proving, then run its journey.

```sh
pnpm verify:sanbi check set-detail
pnpm verify:sanbi check create-song --mobile
```

The exit code is 0 only when every mapped check passed at both sizes with no new console or network errors. Use `--desktop` or `--mobile` for speed while you work. The other size is then reported as not verified, so finish with a full run.

`pnpm verify:sanbi check --all` checks every file in `features/` in turn. It keeps going after a failure, ends with one line for each feature, and exits 0 only when all of them are verified. A feature map without a journey fails.

To look at any page without a journey:

```sh
pnpm verify:sanbi look /11111111-1111-4111-8111-111111111111
```

This opens the path signed in at both sizes, then saves a screenshot and an ARIA snapshot and prints any errors. Use the snapshot to find role and name selectors. Seeded IDs and names are in `src/testUtils/e2e/fixtures.ts`.

To click around by hand, open the `Ready` URL and sign in as the user in `E2E_CLERK_USER_EMAIL`. Clerk test addresses accept the code `424242`.

### Prove something that is not mapped

Passing journeys only prove what they check. If your change is not covered, extend the feature's file in `features/` and its journey in `journeys/`, following the [entry contract](features/README.md#feature-entry-contract). Then run `check`. To confirm that a new check can fail, break the code it covers, run it, and restore the code.

## Evidence

Each `check` writes to `.e2e-runs/<run id>/evidence/<time>-<feature>/`:

- `report.md` lists each check as verified, failed, or not verified, then console and network errors. `report.json` has the same facts.
- `desktop/` and `mobile/` hold a `.png` and a matching `.aria.txt` for each action and its result.
- `recordings/` holds a video of each journey at each size. It shows the description of each check from the feature map before its steps, outlines each target before the action, and holds on each result. Write descriptions that tell a viewer what to look for, and scroll to a result that may be off screen.
- `results/` holds the raw data behind the report.

Standards for a proof:

- Use the paths a user has. Seed or insert data only to set up a precondition.
- Capture the action and the result, then confirm the result from a second view, such as a reload or the database.
- Look at the screenshots and recordings. A passing check does not notice a broken layout. The round `N` and palm tree buttons are development tools, not part of Sanbi.
- Copy the report's `Failed` and `Not verified` sections into your summary. Do not describe them as passing.
- Errors under `Known console errors` were there before your change. Any other error fails the check, so fix it or report it.

### Share it on the pull request

```sh
pnpm verify:sanbi share <pr number> <feature> [another feature]
```

This keeps one evidence comment on the pull request, with each feature's result, recordings and screenshots, and a history of earlier results. Sharing again replaces the features you name and keeps the others, which are marked if they are from an earlier commit. Name them all in one command, starting with the one the pull request changes, because only the first is shown open. Two commands at the same time would overwrite each other.

Share when the pull request is ready for review, and again after later changes that affect the feature. Put the printed link in the `Evidence` line of the description. It stays the same.

The command uses the newest report for the pull request's latest commit, so commit, push, restart the app and run `check` first. The app does not need to be running when you share. It needs `gh` 2.99 or later, signed in with write access.

The repository is public, so anyone can see what you share. Look at the screenshots first. Only the files listed in the report are uploaded. The command stops if the test account's email or ID appeared at any point in a recording, or if private text was removed from a page's snapshot.

Evidence is ignored by git. Share the evidence folder only. `next.log` and `private/` can contain session details, and `private/`, which holds the sign-in, is deleted when the app stops.

## Continuous integration

The `verify_journeys` job in CircleCI runs `.circleci/verify-journeys.sh` on every branch, in three containers that share out the features. The script starts the app, runs `check --all` and stops the app. It also runs locally once `.env.e2e` exists, and replaces `.e2e-runs/public` with what CircleCI would publish. Stop your own app first, because a worktree runs one at a time.

CircleCI sets `CI`, which turns off recordings. Every check still runs, in slow motion as it does for you. To reproduce a failure that only happens there, run with `CI=true`.

The job's logs and artifacts are public. It keeps each feature's `report.md`, and the screenshots and snapshots of checks that were not verified, unless they may show the test account. It never keeps `next.log` or `private/`.

## Cleanup

```sh
pnpm verify:sanbi stop
```

This stops the app and drops its database. Ctrl+C or SIGTERM on the `start` command does the same. If `start` was killed, run `stop` to finish the cleanup. It only touches the run it names, and the evidence stays in place. Removing the worktree removes its evidence too, so copy out anything you still need.

Afterwards `doctor` reports that no app is running, which is expected. Leave `.env.e2e` in place for the next run. Git ignores it.

Never stop an app by process name or port, and never drop a database by hand unless `stop` tells you to.

## Safety

- The commands accept only a loopback Postgres URL and Clerk test keys, and only seed databases that `start` created. Do not work around these checks.
- Do not use `pnpm dev`, `db:push:preview`, `db:seed:prod` or similar scripts to verify a change. They can reach other databases.
- Sentry is turned off in this mode, so a broken build does not report to the real project.

## Troubleshooting

| Symptom                                    | What to do                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `Could not create an E2E database`         | Start Docker, then run `pnpm db:up`.                                                         |
| `The E2E app exited before becoming ready` | Read `next.log` in the run's folder. Another `next dev` in this worktree is the usual cause. |
| Pages redirect to sign-in                  | Run `pnpm verify:sanbi sign-in`.                                                             |
| `unknown flag: --attach`                   | Update `gh` to 2.99 or later.                                                                |
| `Another check is using this app`          | Wait. Each journey resets the data, so checks run one at a time.                             |
