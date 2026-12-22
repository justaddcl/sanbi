# Permissions

Everyone in an organization can view and edit its sets and songs. Only an admin can archive, restore or delete a set or song, or remove a section or song from a set. A member sees the same menus, but the app refuses and says so.

## Sub-features

- `member-edit` lets a member open a set and save new notes.
- `member-set-archive` refuses to archive a set for a member, and the set stays active.
- `member-set-unarchive` refuses to restore a set for a member, and the set stays archived.
- `member-set-delete` refuses to delete a set for a member, and the set is still there.
- `member-song-archive` refuses to archive a song for a member, and the song stays active.
- `member-song-unarchive` refuses to restore a song for a member, and the song stays archived.
- `member-song-delete` refuses to delete a song for a member, and the song is still there.
- `member-set-song-remove` refuses to remove a song from a set for a member, and the song is still there.
- `member-section-delete` refuses to delete a section for a member, and the section is still there.
- `admin-set-archive` lets an admin archive a set and restore it.
- `admin-set-delete` lets an admin delete a set, which leaves the dashboard.
- `admin-song-archive` lets an admin archive a song and restore it.
- `admin-song-delete` lets an admin delete a song.
- `admin-set-song-remove` lets an admin remove a song from a set.
- `admin-section-delete` lets an admin delete a section.

## How to get to it (user POV)

- Open a set and choose the actions menu beside its date, or beside a section or song.
- Open a song and choose the actions menu beside its name.
- Open an archived set or song and choose `Unarchive this set` or `Unarchive this song` in the banner.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- `test.use({ role: "member" })` seeds the signed-in user as a member. Without it they are an admin.
- The restore checks archive the seeded set or song in the database first.

Run `pnpm verify:sanbi check permissions`. It performs these steps.

- **Edit as a member.** Edit the set's notes and choose `Save notes`. They are still there after a reload.
- **Try each admin action as a member.** Choose `Open actions menu`, then `Archive set`, `Delete set`, `Archive`, `Delete song`, `Remove from section` or `Delete section`, and confirm in the dialog if there is one. A message such as `Set could not be archived: FORBIDDEN` appears.
- **Try to restore as a member.** Choose `Unarchive this set` or `Unarchive this song`. The same kind of message appears.
- **Confirm nothing changed.** Reload the page and read the record from the database after each attempt.
- **Do the same as an admin.** Each action succeeds, the page updates, and the database agrees.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- The set's own menu is the first `Open actions menu` on the page. Scope to the section card or song row for the others.
- A refusal is also a failed request in the console. Wrap the attempt in `proof.expectRefusal`, which accepts only that refusal and fails if it never happens.
- A song that is in a set or has a tag cannot be deleted by anyone, because the database refuses. The journey uses a song with neither.
- There is one Clerk test account, so the member and the admin are the same person with a different role in the database.
- Not mapped, so no report covers it: the owner role, which is currently refused admin actions like a member.
