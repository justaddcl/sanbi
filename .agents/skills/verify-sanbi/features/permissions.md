# Permissions

Everyone in an organization can view and edit its sets and songs. Only an owner or admin can archive, restore or delete a set or song, or remove a section or song from a set. A member's menus leave those actions out, and the server refuses them too.

## Sub-features

- `member-edit` lets a member open a set and save new notes.
- `member-set-archive` leaves out the action to archive a set for a member and refuses the request, so the set stays active.
- `member-set-unarchive` leaves out the action to restore a set for a member and refuses the request, so the set stays archived.
- `member-set-delete` leaves out the action to delete a set for a member and refuses the request, so the set is still there.
- `member-song-archive` leaves out the action to archive a song for a member and refuses the request, so the song stays active.
- `member-song-unarchive` leaves out the action to restore a song for a member and refuses the request, so the song stays archived.
- `member-song-delete` leaves out the action to delete a song for a member and refuses the request, so the song is still there.
- `member-set-song-remove` leaves out the action to remove a song from a set for a member and refuses the request, so the song is still there.
- `member-section-delete` leaves out the action to delete a section for a member and refuses the request, so the section is still there.
- `admin-set-archive` lets an admin archive a set and restore it.
- `admin-set-delete` lets an admin delete a set, which leaves the dashboard.
- `admin-song-archive` lets an admin archive a song and restore it.
- `admin-song-delete` lets an admin delete a song.
- `admin-set-song-remove` lets an admin remove a song from a set.
- `admin-section-delete` lets an admin delete a section.
- `owner-set-archive` lets an owner archive a set and restore it.
- `owner-set-delete` lets an owner delete a set, which leaves the dashboard.
- `owner-song-archive` lets an owner archive a song and restore it.
- `owner-song-delete` lets an owner delete a song.
- `owner-set-song-remove` lets an owner remove a song from a set.
- `owner-section-delete` lets an owner delete a section.

## How to get to it (user POV)

- Open a set and choose the actions menu beside its date, or beside a section or song.
- Open a song and choose the actions menu beside its name.
- Open an archived set or song and choose `Unarchive this set` or `Unarchive this song` in the banner.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- `test.use({ role: "member" })` seeds the signed-in user as a member. `owner` works the same way. Without it they are an admin.
- The restore checks archive the seeded set or song in the database first.

Run `pnpm verify:sanbi check permissions`. It performs these steps.

- **Edit as a member.** Edit the set's notes and choose `Save notes`. They are still there after a reload.
- **Look for each admin action as a member.** Choose `Open actions menu` on the set, song, section and set song. The menu shows actions such as `Edit set details`, but not `Archive set`, `Delete set`, `Archive`, `Delete song`, `Remove from section` or `Delete section`. An archived set or song shows its banner without `Unarchive this set` or `Unarchive this song`.
- **Send the request anyway.** `createApi(page)` sends each action with the member's sign-in. The API refuses with `FORBIDDEN`.
- **Confirm nothing changed.** Reload the page and read the record from the database after each attempt.
- **Do the same as an admin, then as an owner.** Choose each action, and confirm in the dialog if there is one. Each action succeeds, the page updates, and the database agrees.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- The set's own menu is the first `Open actions menu` on the page. Scope to the section card or song row for the others.
- The member's requests are sent with `createApi`, so they do not appear in the console. The screenshot shows the menu, not the refusal.
- A song that is in a set or has a tag cannot be deleted by anyone, because the database refuses. The journey uses a song with neither.
- There is one Clerk test account, so the member, admin and owner are the same person with a different role in the database.
