# Add a song to a set

A user can put a song from the library into a section of a set, with a key and notes, starting from the set, the song, or search.

## Sub-features

- `add-song-cancel` leaves the set unchanged when the dialog is dismissed.
- `add-song-from-section` adds a song with the button on a section, which selects that section.
- `add-song-stored` keeps the song, key, position and notes after a reload.
- `add-song-from-header` adds a song with the set's `Add a song` button and a chosen section.
- `add-song-from-empty-set` adds a song and its first section to a set that has none.
- `add-song-from-song` adds a song from its own page in five steps.
- `add-song-from-search` adds a song from its actions in global search.

## How to get to it (user POV)

- Choose the plus button on a section of a set.
- Choose `Add a song` on a set. It is beside the title on desktop and full width under the notes on mobile.
- Choose `Add a song` in the empty state of a set with no sections.
- Choose `Add to a set` on a song's page.
- Open global search, open a song's actions, and choose `Add to a set`.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- `E2E Set Detail Anthem` (preferred key A) is in the library and in no set.
- The empty set does not exist in the seed. The journey inserts one for July 4, 2099.

Run `pnpm verify:sanbi check add-song-to-set`. It performs these steps.

- **Open from a section.** Choose `page.getByRole("button", { name: "Add song to E2E Full Band section" })`. The song picker opens.
- **Pick the song.** Fill `dialog.getByPlaceholder("Search songs or tags")` with the song name and choose the result. The heading reads `Add song to set`.
- **Cancel.** Press Escape. The dialog closes and no row is stored.
- **Add from the section.** Reopen and pick the song. The `E2E Full Band` radio is already checked. Choose `D` in the `Song key` combobox, fill `Song notes`, and choose `Add song`. `Song added to the set!` appears and the section shows the song.
- **Confirm it was stored.** The database has one row with the key, position and notes. After a reload the section still shows them, and the set reads `5 songs`.
- **Add from the header.** Choose `page.getByRole("button", { name: "Add a song" })` and pick the song. `Add song` stays disabled until a section radio is chosen.
- **Add to an empty set.** Open the inserted set. `No songs... yet` is shown. Choose `Add a song`, pick the song, choose a type in the `Add a set section` combobox, and choose `Add section to set`. The new section is selected and the song can be added.
- **Add from the song.** On the song's page choose `Add to a set`, then the set, `E2E Prayer`, the position, the key, and `Add song to set` on the review step. The set shows the song.
- **Add from search.** Choose `Open global search`, search for the song, choose `Open actions for E2E Set Detail Anthem`, then `Add to a set`. The same five steps follow.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- There are two dialogs. From a set it ends with `Song added to the set!`. From a song or search it ends with `Song added to set!`.
- The toast alone is not proof. Reload the set and find the song.
- Songs are numbered across the whole set, so adding one shifts the numbers below it.
- These flows log known console errors, listed in `src/scripts/verify/knownErrors.ts`. Reports show them under `Known console errors`.
- Not mapped, so no report covers them: `Add another song`, dragging to choose a position, and creating a set from the song's dialog. `tests/e2e/songs` covers the last two.
