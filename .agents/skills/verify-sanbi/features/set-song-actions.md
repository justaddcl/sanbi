# Reorder, move and remove songs in a set

Each song on a set has a menu that moves it up or down within its section, moves it to the section before or after, or removes it from the set. The songs are numbered from the top of the set to the bottom, so the numbers follow every change.

## Sub-features

- `set-song-order-choices` disables moving up for the first song of a section and down for the last, and leaves out both for a section's only song.
- `set-song-section-choices` disables moving to the previous section from the first section, and to the next from the last.
- `set-song-reorder` moves a song up within its section and renumbers the songs, which survives a reload.
- `set-song-move` moves a song to the end of the next section and closes the gap it left, which survives a reload.
- `set-song-remove-cancel` asks before removing a song, and keeps every song in place when cancelled.
- `set-song-remove` removes a song and renumbers the songs after it, which survives a reload.

## How to get to it (user POV)

- Open a set and choose the actions menu on a song's row.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- The journey adds two songs to the seeded set's first section, so that it has three. The other three sections have one song each, six in all.

Run `pnpm verify:sanbi check set-song-actions`. It performs these steps.

- **Open a song's menu.** Within `getSectionCard(page, sectionName)`, take the `song-item` test ID that contains the song name and choose `Open actions menu`. The items are menu items named `Move up action`, `Move down action`, `Move to previous section action`, `Move to next section action` and `Remove from section action`. Press `Escape` to close the menu.
- **Reorder.** Choose `Move up` on the third song of the first section. `Moved song up` appears and the song becomes number `2.`.
- **Move.** Choose `Move to next section` on the second song of the first section. `Song moved to the next section` appears. It is now last in the second section, and the first section is numbered `1.` and `2.`.
- **Cancel a removal.** Choose `Remove from section`. The `alertdialog` names the song and the section. Choose `Cancel`. Nothing changes.
- **Remove.** Choose `Remove from section` again, then `Remove song`. `Song removed` appears, the count reads `5 songs` and the later songs move up a number.
- **Confirm each change.** Compare every section's `song-content` rows, in order with their numbers, on the page and again after `page.reload()`. Read the section and position of every song in the set from the database.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- The seed has one song in each section, which leaves nothing to reorder. The journey inserts two more as a precondition.
- A song moved to another section goes to the end of it, in both directions.
- A song row has no accessible name. Its menu button is in the `song-item` test ID, around `song-content`.
- The menus of the section, set and songs all have a button named `Open actions menu`.
- A section's only song has no `Move up` or `Move down` at all, rather than disabled ones.
- Removing a song needs an owner or admin. [Permissions](permissions.md) covers what members are refused.
- Not mapped: moving down, moving to the previous section, a set with only one section, members reordering and moving, a change that the server rejects, and replacing or editing a song.
