# Sanbi verification map

This directory is the maintained source for verifying what Sanbi users can do. Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- `pnpm verify:sanbi start` is running for this worktree, and `pnpm verify:sanbi doctor` passes.
- The user is an admin of the `E2E Stoneway` organization. A journey can make them a member or owner instead with `test.use({ role: "member" })`.
- `E2E Riverside` is a second organization that the user does not belong to. Everything in it has `Riverside` in its name.
- Every journey starts by resetting the database to `src/server/db/seed-e2e.ts`. Anything you added by hand is lost when you run a check.
- Never drive an app that this worktree did not start.

## Driving conventions

- `pnpm verify:sanbi check <feature>` runs `journeys/<feature>.journey.ts` at 1280x720 and 390x844.
- Prefer roles and accessible names over CSS selectors. Use an existing test ID when a row or card has no name.
- Take names and IDs from `src/testUtils/e2e/fixtures.ts`. Put steps that several features share in `journeys/app.ts`.
- Use `proof.viewport` only where the user's path really differs, such as the mobile navigation.
- Wait for something the user can see. Never wait for a fixed time.

## Proof and skip reporting

- Wrap the steps for each check in `proof.check("<id>", ...)`. It saves the result, and saves the screen again if the steps fail.
- Call `proof.capture("<label>")` before an action that changes the screen, such as submitting a form.
- Confirm a change from a second view, such as a reload or a database query.
- Wrap steps that the server should refuse in `proof.expectRefusal("<procedure>", ...)`. It allows the errors of that one refusal, and fails if the server accepts the request. Do not list a refusal as a known console error.
- To prove what the server refuses when the app offers no button for it, send the request with `createApi` from `journeys/api.ts`. Send the same request for the user's own record too, so that a mistake in the request cannot pass as a refusal.
- Put independent checks in separate tests, so that one failure does not hide the others.
- A check that is mapped but never reached is reported as not verified. Do not remove it to get a clean report.
- If the seed lacks something a journey needs, let the journey fail or insert the data as a precondition, and say so in `Gotchas`.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing what the user sees. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists each check as ``- `id` what it proves``. The report is built from this list, so every ID needs a `proof.check` in the journey.
2. `How to get to it (user POV)` lists every entry point.
3. `Driving it with Playwright` starts with `Preconditions:`, then pairs each user action with its selector and the result to expect.
4. `Gotchas` lists traps, and what is not mapped.

Keep implementation details out of the map.

## Features

- [Set detail](set-detail.md) covers opening a set, its contents, collapsing sections, and editing notes.
- [Add a song to a set](add-song-to-set.md) covers all five entry points, cancelling, and what is stored.
- [Song actions in a set](set-song-actions.md) covers viewing, editing, replacing, reordering, moving and removing a song, cancelling, and what is stored.
- [Create a song](create-song.md) covers the form, required fields, saving, search, and cancelling.
- [Song resources](song-resources.md) covers viewing, linking, editing and unlinking, the empty state, and suggested names.
- [Create a set](create-set.md) covers the form, required fields, cancelling, saving, refusals, and what is stored.
- [Duplicate a set](duplicate-set.md) covers the form, cancelling, and what the copy and the source hold.
- [Create a team](create-team.md) covers the form, a taken name, and what the new owner can do.
- [Permissions](permissions.md) covers what a member is refused, and what an admin or owner can do, with sets, songs and sections.
- [Organization separation](organization-separation.md) covers links, search and requests aimed at another organization.
