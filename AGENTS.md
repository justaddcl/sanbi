# Sanbi Agent Guide

This file captures project conventions for coding agents and reviewers. It applies to the whole repository. Cursor-specific rules live in `.cursor/rules/sanbi-rules.mdc`; keep this file and that file aligned when changing agent guidance.

See the [Sanbi V0 PRD](PRD_V0.md) for the product scope and acceptance criteria.

## Codebase Defaults

- Use TypeScript with accurate types. Prefer existing local patterns, helpers, schemas, and component APIs over new abstractions.
- Prefer named exports and small, focused modules. Add abstractions only when they remove real duplication or clarify a shared boundary.
- Use Zod schemas for validation and existing router/procedure patterns for API work.
- Keep edits scoped to the requested behavior. Do not clean up unrelated files as part of feature or review work.

## Testing Conventions

- Prefer real application code in tests. Mock only hard boundaries such as network clients, auth/session providers, browser APIs, time, randomness, or data access seams.
- When mocking is necessary, keep the mock narrow and explicit. Avoid mocking components only to make assertions easier; assert behavior through accessible UI, submitted inputs, query invalidation, or injected dependency calls.
- Put reusable test helpers in `src/testUtils` and import them through `@testUtils/*`.
- Organize test helpers by model/domain or concern, for example `models/resource`, `models/user`, and `generators`.
- Fixture helpers should return complete valid objects and accept partial overrides.
- Generate IDs, names, URLs, and other incidental data through shared generators instead of hard-coded literals.
- Assertions should reference values from fixture objects or test-local variables. Avoid duplicating exact strings or manually retyping input values unless the literal text is the behavior under test.
- Prefer integration-style component tests for user workflows and unit tests for pure helpers, validation, and backend service logic.
- Do not assert incidental rendering details that users do not experience and maintainers do not care about.

## Backend Procedure Tests

- Isolate business logic from the database with explicit dependency injection.
- Name injected seams by what they do in this codebase, such as `resourceDataAccess`, unless a broader repository pattern already exists.
- Cover authorization, missing data, cross-organization access, no-op updates, changed-field writes, validation/normalization, and expected conflict/error mappings.
- Avoid real database calls in unit tests. Use integration tests only when the database contract itself is what needs coverage.

## Proving Changes

- If a change affects what users can see or do, prove it in the real app with the [`verify-sanbi` skill](.agents/skills/verify-sanbi/SKILL.md) before calling it ready. Do this without waiting to be asked.
- In the same PR, add or update the [feature map](.agents/skills/verify-sanbi/features/README.md) and journey for what changed. Cover the ways it can go wrong, such as invalid input, cancelling, and missing permission, as well as the main path.
- For each new or changed check, break the code it covers, confirm that the report says `FAILED`, then restore the code.
- Also run the checks for other mapped features that the change could affect. A refactor that should not change behavior needs only these existing checks.
- The change is proved only when the final commit is `VERIFIED` at both sizes. Put the commit, the results, the deliberate break, and anything failed or not verified in the PR's Verification section.
- When the PR is ready for review, post the evidence with `pnpm verify:sanbi share <pr> <feature> [another feature]`, so that reviewers can see the change without running it. Name every feature you checked, with the one you changed first. This keeps one evidence comment up to date, so never post evidence in a separate comment.
- Never remove a check, loosen it, or add a known console error to get a clean report. If something cannot be proved, say so and do not call the PR ready.
- Skip this for changes that cannot affect the running app, such as docs, tests, and CI config.

## Risk and Blast Radius

- Start every PR description with this block:

  ```markdown
  **Risk:** Low, Medium or High · **Blast radius:** Low, Medium or High, <who or what is affected>
  **Check before merging:** <what only a person can confirm, or None>
  **Undo:** <how to reverse it, and whether data is affected>
  **Evidence:** <link to the evidence comment, or why there is none>
  ```

- Risk is how likely the change is to go wrong. Low is small or well proved, and easy to undo. Medium is new logic, or something not fully proved. High is complex, largely unproved, or hard to undo.
- Blast radius is what gets hurt if it does go wrong, however unlikely. Set it by what the change touches:
  - Low: docs, tests, local tooling, or a cosmetic change to one screen.
  - Medium: how a feature works, shared components, builds, error reporting, or anything that publishes data.
  - High: sign-in, permissions, separation between organizations, database migrations, deleting or overwriting user data, secrets, payments, or production settings.
- The higher of the two decides the review. Low means skim the summary and evidence. Medium means read the files the PR points to. High means a full review by a person. When unsure, pick the higher level.
- For Medium or High, add a `Risk details` section further down. Say what reaches production, what could break, and which files to read first.
- Reviewers, including agents, work out their own levels from the diff before reading the author's. Report any rating that is too low as a finding.
- Update the block when later commits change it. A rating alone never gives permission to merge; see [Merging](#merging).
- Fetch the current PR description before every edit, and leave Greptile's section exactly as it is. Replacing it from an old copy has erased the score twice.

## Merging

- A person merges, or asks for the merge. The one exception is `pnpm merge:sanbi <pr>`, which is the only way an agent may merge without being asked. It takes only changes to docs, tests and `verify-sanbi` maps and journeys.
- Only the managing agent runs it, never the author of the PR.
- Run it from an up to date checkout of `main`. It refuses unless that checkout is at the newest `main`, with no local changes to `src/scripts/`, `package.json` or the lockfile. This stops mistakes, such as running a PR's own copy of the command, not an agent that sets out to get around it.
- Read the diff first, then pass the full ID of the commit you read and your own ratings, `--reviewed <commit> --risk low --blast-radius low`. After a new commit, read the diff again. When a test or journey changed, add `--breaks-confirmed "<what was broken and that it reported FAILED>"`. It is posted publicly, so write one line of at most 300 characters in your own words, never pasted output. Try `--dry-run` first.
- If it refuses, fix the cause the normal way or leave the PR to a person. Never merge another way, and never edit a description, rating or review state to get a pass.
- After a merge, run `pnpm merge:sanbi --check-main`. While it says `waiting`, check again later. If it says `broken`, tell the maintainer. Do not add `-s` to pnpm, which turns every failing exit code into 1.

## Review Conventions

- When reviewing agent-written code, look for stale mocks, duplicated fixture setup, hidden assumptions about organization membership or active context, unclear names, and helpers/components defined in a file only because it was convenient.
- Reuse existing production helpers before creating similar logic. If logic cannot be reused directly, extract a focused helper and add tests for it.
- Ask whether each test would fail for the real regression it claims to cover. Tests that only verify the mock shape are weak coverage.
- Prefer comments and documentation for non-obvious behavior; avoid comments that restate obvious code.

## PR Comment Handling

- Verify each PR finding against the current code before changing anything.
- Fix actionable issues. Skip obsolete, duplicate, or non-actionable comments with a short rationale.
- Keep each fix traceable to the review thread it addresses.
- Validate with the smallest relevant test set plus typecheck/lint when practical.
- After pushing commits that address review feedback, re-check open PR threads.
- If the pushed changes directly address a thread, leave a concise reply explaining what changed and include a link to the commit that addressed it. Then resolve that thread.
- It is appropriate to answer GitHub review threads with reasoning, tradeoffs, or intent when the answer will help human reviewers or review bots such as Greptile and CodeRabbit evaluate the code.
- Do not resolve threads that were not directly addressed by the pushed changes. Do not merge unless explicitly asked, except as [Merging](#merging) allows.
