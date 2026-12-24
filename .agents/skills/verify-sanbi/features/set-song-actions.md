# Song actions in a set

Each song on a set has a menu that opens the song's page, edits its key and notes for this set, replaces it with another song, moves it up or down within its section, moves it to the section before or after, or removes it from the set. The songs are numbered from the top of the set to the bottom, so the numbers follow every change.

## Sub-features

- `set-song-order-choices` disables moving up for the first song of a section and down for the last, and leaves out both for a section's only song.
- `set-song-section-choices` disables moving to the previous section from the first section, and to the next from the last.
- `set-song-reorder` moves a song up within its section and renumbers the songs, which survives a reload.
- `set-song-move` moves a song to the end of the next section and closes the gap it left, which survives a reload.
- `set-song-move-down` moves a song down within its section and renumbers the songs, which survives a reload.
- `set-song-move-previous` moves a song to the end of the previous section, which survives a reload.
- `set-song-view` opens the page of the song whose menu was used.
- `set-song-edit-cancel` discards a new key and notes, and keeps the original values when the editor is opened again.
- `set-song-edit-unchanged` keeps `Save` disabled until something changes.
- `set-song-edit` changes a song's key and notes for this set only. The song's own page and its other sets keep theirs.
- `set-song-edit-again` saves a new key, then without reloading shows it when the editor is reopened, with `Save` disabled. Changing only the notes afterwards keeps the new key.
- `set-song-edit-saving` disables `Edit song` while a save is in progress, also after its section is collapsed and expanded. Once saved, the editor shows the new values before the set has been fetched again.
- `set-song-edit-clear-notes` saves empty notes for a song in a set, which survives a reload.
- `set-song-replace-cancel` changes nothing when a replacement is cancelled at the confirmation.
- `set-song-replace-same` shows an error and changes nothing when a song is replaced with itself.
- `set-song-replace` puts the chosen song in the same place, with the old song's key and notes for this set, and changes no other song.
- `set-song-remove-cancel` asks before removing a song, and keeps every song in place when cancelled.
- `set-song-remove` removes a song and renumbers the songs after it, which survives a reload.

## How to get to it (user POV)

- Open a set and choose the actions menu on a song's row.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- The journey adds two songs to the seeded set's first section, so that it has three. The middle one has its own key (E) and notes in this set. The other three sections have one song each, six in all.
- `E2E Song Detail Add Mobile` is in the library and in no set. It is the replacement.

Run `pnpm verify:sanbi check set-song-actions`. It performs these steps.

- **Open a song's menu.** Within `getSectionCard(page, sectionName)`, take the `song-item` test ID that contains the song name and choose `Open actions menu`. The items are menu items named `Move up action`, `Move down action`, `Move to previous section action`, `Move to next section action` and `Remove from section action`. Press `Escape` to close the menu.
- **Reorder.** Choose `Move up` on the third song of the first section. `Moved song up` appears and the song becomes number `2.`.
- **Move.** Choose `Move to next section` on the second song of the first section. `Song moved to the next section` appears. It is now last in the second section, and the first section is numbered `1.` and `2.`.
- **Cancel a removal.** Choose `Remove from section`. The `alertdialog` names the song and the section. Choose `Cancel`. Nothing changes.
- **Move the other way.** Choose `Move down` on the first song, and `Move to previous section` on the only song of the second section. `Moved song down` and `Song moved to the previous section` appear.
- **View.** Choose `View song details` on the second section's song. Its page opens, with its name as the heading and its notes.
- **Edit.** Choose `Edit song` on the first song. `Save` is disabled. In the section card, choose `D` in the card's only combobox, shown under `Song key`, and fill the `Song notes` textbox. `Cancel` restores the values, also in a reopened editor. `Save` shows `Updated song`. The song's page still has key `G` and its own notes. Emptying the textbox and choosing `Save` removes the notes from the row.
- **Edit again.** Without reloading, save only key `D`, then choose `Edit song`. It shows `D` with `Save` disabled. `Cancel`, choose `Edit song`, change only the notes and save. The stored key is still `D`, also after a reload.
- **While saving.** Hold the `setSectionSong.updateDetails` request and save. `Edit song` is disabled, and still is after collapsing and expanding the section. Hold `set.get`, release the save and choose `Edit song`. The editor shows the saved values with `Save` disabled.
- **Cancel a replacement.** Choose `Replace song` on the second song, search in `Search songs or tags` and choose the result. The dialog asks to confirm. Choose `Cancel`.
- **Replace with itself.** Pick the same song, then choose `Replace song`. `Cannot replace a song with itself` appears and the dialog stays open.
- **Replace.** Pick the other song and choose `Replace song`. `Song replaced` appears. The new song is number `2.`, with the key and notes the old one had in this set.
- **Remove.** Choose `Remove from section` again, then `Remove song`. `Song removed` appears, the count reads `5 songs` and the later songs move up a number.
- **Confirm each change.** Compare every section's `song-content` rows, in order with their numbers, on the page and again after `page.reload()`. Read the section and position of every song in the set from the database. For an edit or replacement, compare every set entry and song row before and after, and for a cancellation or error expect no difference.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- The seed has one song in each section, which leaves nothing to reorder. The journey inserts two more as a precondition.
- The edit check also inserts a set on July 4, 2099 that has the edited song.
- Replacing keeps the set entry, so its key and notes pass to the new song. They are not the new song's preferred key or notes, and the confirmation does not say so.
- While a song is edited its row has no `song-content` test ID, and its key dropdown has no accessible name. Only one song is edited at a time, so scope its fields and buttons to the section card.
- A song moved to another section goes to the end of it, in both directions.
- A song row has no accessible name. Its menu button is in the `song-item` test ID, around `song-content`.
- The menus of the section, set and songs all have a button named `Open actions menu`.
- A section's only song has no `Move up` or `Move down` at all, rather than disabled ones.
- Removing a song needs an owner or admin. [Permissions](permissions.md) covers what members are refused.
- Not mapped: a set with only one section, members viewing, editing, replacing, reordering and moving, saving an edit with only the key changed, leaving the replace dialog with `Escape` or `Back to song search`, a replacement that is already in the set, and a change that the server rejects.
