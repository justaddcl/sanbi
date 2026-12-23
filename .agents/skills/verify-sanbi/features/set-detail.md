# Set detail

Set detail shows one set in full, with its date, event type, notes, and every song in playing order under its section. The notes can be edited in place.

## Sub-features

- `set-open-dashboard` opens the set from its card on the dashboard.
- `set-content` shows the date, event type, song count, notes, sections in order, and numbered songs with key and notes.
- `set-open-history` opens the set from a song's play history.
- `set-section-toggle` collapses and expands a section.
- `set-notes-cancel` discards an unsaved edit to the set notes.
- `set-notes-save` saves new set notes, which survive a reload.

## How to get to it (user POV)

- Choose the set's card under `Upcoming sets` on the dashboard.
- Choose a set in the play history at the bottom of a song's page.
- Open a link to `/<organization id>/sets/<set id>`.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- The seeded set is on June 6, 2099. It has four sections with one song each.

Run `pnpm verify:sanbi check set-detail`. It performs these steps.

- **Open from the dashboard.** Go to `paths.dashboard` and choose the card with `page.getByRole("link", { name: "Open E2E Sunday Gathering set" })`. The URL ends with the set ID and the heading reads `June 06`.
- **Read the set.** `page.getByTestId("set-section-card").getByRole("heading")` lists the four sections in order. The first song reads `1.`, `G`, `E2E Anchored Hymn`, and its set notes. The second song continues the count with `2.`.
- **Open from play history.** On the song's page, choose the history link that contains `E2E Sunday Gathering` and `E2E Full Band`. The same set opens.
- **Collapse a section.** Choose `page.getByRole("button", { name: "Collapse E2E Full Band section" })`. Its song disappears. Choose the button again, now named `Expand E2E Full Band section`, and the song returns.
- **Cancel an edit.** Choose `page.getByRole("button", { name: "Edit notes" })`, type in the textbox, and choose `Cancel`. The original notes return.
- **Save an edit.** Edit again and choose `Save notes`. `Set notes updated!` appears, and the new notes are still there after `page.reload()`.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- Songs on the dashboard card are links to the song, not the set. Click the card's corner.
- The date heading has no year. The seeded set reads `June 06`.
- Every section and song has a button named `Open actions menu`. Scope to the section card or song row first.
- Not mapped, so no report covers them: editing set details, adding or changing sections, replacing or editing a song in the set, and archiving or deleting a set. [Set song actions](set-song-actions.md) covers reordering, moving and removing songs, [Duplicate a set](duplicate-set.md) covers copying a set, and `tests/e2e/sets` covers replacing one.
