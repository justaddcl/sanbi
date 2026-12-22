# Sanbi V0 PRD

This brief describes the V0 product target. Some of the workflows below are still to be built.

## Product summary

Sanbi helps church worship leaders plan services, manage their song library and see when they last used a song.

V0 tests whether one worship leader can plan a service in their team's workspace. Their main tasks are to

- Create and manage a team workspace.
- Create sets by event type and date.
- Add, remove, replace, reorder, and annotate songs in sets.
- Plan a service in one ordered list, with standalone notes for readings, welcomes and other cues.
- Manage a reusable song library.
- Track when songs have been used and in what key.
- Copy formatted set text for sharing elsewhere.

## Primary user

The primary user is a church worship leader.

They are busy, may use both desktop and mobile, and need the app to be obvious without training.

The product should feel:

- Calm
- Clear
- Lightweight
- Warm
- Useful
- Fast
- Slightly playful
- Practical over decorative

## Product principles

- Mobile and desktop are equally important.
- Set Detail is the primary planning workspace.
- Dashboard is a planning home base, not an editor.
- Avoid generic SaaS dashboards and KPI cards.
- Prefer direct lists, rows, sections, timelines, rails, and clear actions.
- Do not hide core actions in menus when they are central to the workflow.
- Make archive the default removal action. Keep permanent deletion in the archive.
- Keep V0 simple, but preserve paths for later team switching, permissions, templates, sharing, and imports.

## V0 scope

### In scope

- Clerk authentication and account management.
- One active organization/team per user.
- Organization creation for users without a team.
- Organization/team settings.
- Event type management.
- Set section type management.
- Tag management.
- Date-ordered dashboard for upcoming sets.
- Sets Library with filters.
- Set Detail builder.
- Songs Library with quick add-to-set action.
- Song Detail with notes, tags, resources, and usage history.
- Unified song search across titles and tags.
- Create, archive, restore, delete and duplicate sets.
- Create, archive, restore, delete and manage songs.
- Add, remove, reorder, and replace songs in sets.
- Add, remove, and reorder sections and standalone notes in sets.
- Per-song preferred key.
- Per-set song key override.
- Global song notes.
- Set-level notes.
- Set-specific song notes.
- Generic titled URL resources.
- Copy formatted set text to clipboard.
- Admin-assisted song library seeding for pilot churches.

### Out of scope for V0

- Team switching.
- Invitations.
- Multi-member collaboration.
- Structured rosters, service areas, team member records, assignments and rotations.
- Structured service timings and chord progressions.
- Full role/permission management UI.
- Public marketing site.
- Public share links.
- Generated share images.
- Formal set templates.
- Recurrence schedules.
- Notifications/reminders.
- Self-serve CSV or Planning Center import.
- Resource type taxonomy.
- Advanced cross-object search.
- Song completion checklist.
- Self-serve workspace archiving, recovery, workspace deletion and account deletion.
- Slug-based URLs and slug editing.
- A dedicated Search page.
- Dashboard event categories, readiness cues and missing-set prompts.
- New song favourite controls and filters.
- Moving standalone notes between ordering lists.
- Clerk vs. better-auth migration/evaluation.
- Tempo, BPM, time signature, artist, album, or recording metadata as primary song fields.

## Future planning

A worship leader should be able to record who's serving in each area for a particular set, such as worship, sound or slides. Start with per-set assignments. An assignment can use a typed name for a guest or a reusable team member record for someone who serves regularly. A team member record can exist without a Sanbi account and can be linked to one later. Team groups, invitations and rotations can follow once per-set assignments work. In V0, leaders can put the roster in set notes and include it when they copy the plan.

## Authentication and account management

V0 uses Clerk for authentication, account creation, and account management.

Acceptance criteria:

- User can sign up.
- User can sign in.
- User can sign out.
- User can change email through Clerk.
- User can change password through Clerk.
- User can change name through Clerk.
- Sanbi app shell includes a clear user/account affordance.
- Use Clerk for self-serve account changes. Route deletion requests through pilot support.

## Organization and onboarding

Sanbi supports multiple workspaces. A V0 user can belong to one active workspace.

- Signed-in users without a workspace go to team creation before they can access the planning pages.
- The server creates the workspace, the signed-in user’s owner membership and the workspace defaults together. If setup fails, the user can retry without leaving a partial workspace.
- Owners can perform the same song, set and settings actions as admins in their workspace. Verify this with a newly onboarded owner.
- Use workspace IDs in routes and show the team name in the app shell. Workspace display names can repeat.
- Member and role management are out of scope.

## Team archive and deletion

Pilot support handles workspace and account deletion requests. Confirm the requester owns the workspace and resolve workspace-owned data before completing account deletion. During pilot setup, verify that Clerk account controls cannot bypass this flow. Workspace archiving and the recovery screen are future work.

## Settings

- **Workspace** lets the owner rename the team and change its time zone.
- **Archive** lists archived songs and sets for restoration or permanent deletion.
- **Event types** lets users create and rename event types.
- **Set section types** lets users create and rename section types. Delete a type only if no section uses it.
- **Tags** lets users create and rename tags, and delete them with confirmation. Deleting a tag removes it from songs.

## Event types

Each workspace starts with `Sunday Service` and `Team Meeting`. Users can create and rename event types. Names are unique within their workspace.

## Sets

A set is identified by event type plus date. V0 supports one active set per event type and date. If a pilot needs two separate plans for the same event type and date, revisit this rule and give each plan a visible time or label.

Acceptance criteria:

- Set has event type.
- Set has date.
- Set has optional set notes.
- Set has archived state.
- Set can be empty.
- A set can contain standalone notes even when it has no sections or songs.
- Newly created set starts blank.
- Create, edit, duplicate and restore check for an active set with the same event type and date. Show the conflict and let the user choose another event type or date. Leave the original set as it was if the change cannot be saved. Archived sets do not reserve that date and event type.
- Users can archive and restore a set.
- A set can be permanently deleted from Settings → Archive after confirmation.
- Deleting a set dated today or earlier warns that related song usage history will be removed.

Set display examples:

- `Sunday Service - August 7`
- `Team Meeting - August 12`
- `Good Friday Service - April 18`
- `Retreat AM Session - June 3`

## Set sections

Set section types are reusable vocabulary. Set sections are per-set instances.

Default section types for new teams:

- `Full Band`
- `Prayer`
- `Lord's Supper`

Acceptance criteria:

- User can add a section to a set.
- User can remove a section from a set.
- User can reorder sections.
- User can rename/change a section's section type.
- A section can contain songs, standalone notes or both. A section with neither shows an empty state.
- Removing a section from a set does not delete the reusable section type.
- Renaming a section type updates labels everywhere the type is used.
- Deleting a section type is blocked if it is used.

## Songs

Songs are reusable library records scoped to a team.

Song creation:

- Only song title is required.
- Preferred key is optional.
- Tags are optional.
- Notes are optional.
- Resources are optional.

Song title duplicate behavior:

- For duplicate detection, trim leading and trailing whitespace and compare song titles case-insensitively.
- Song titles are not strictly unique.
- If creating a song with an exact normalized match, warn the user.
- User can choose existing song or create a new song anyway.
- Fuzzy matches may appear as suggestions but should not block creation.

Song metadata in V0:

- Title
- Preferred key
- Notes
- Tags
- Resources
- Archived state
- Usage history

Out-of-scope song metadata:

- Artist
- Recording
- Album
- BPM
- Time signature
- Performance arrangement metadata as primary fields
- Tempo field should remain hidden/unused in V0 if present in schema.

## Song keys

V0 keeps the current full key list with enharmonic variants:

- C
- C#
- Db
- D
- D#
- Eb
- E
- F
- F#
- Gb
- G
- G#
- Ab
- A
- A#
- Bb
- B

Acceptance criteria:

- Song preferred key may be unset.
- Set-specific song key may be unset.
- Adding a song to a set defaults the placement key from preferred key when available.
- User can override the key per set placement.
- Set-specific key does not change the song's preferred key.

## Set songs

A song placement in a set has its own section, position, key, and set-specific notes.

Acceptance criteria:

- User can add an existing song to a set.
- User can quick-create a song and add it to a set.
- Quick-create requires title only.
- User can remove a song placement from a set.
- Removing a song placement does not remove the song from the library.
- User can reorder songs within a section.
- User can move songs between sections.
- User can use drag-and-drop and button/menu-based reorder controls.
- Same song can appear multiple times in the same set.
- Same song can appear multiple times in the same section.
- UI warns when adding a song already present in the set or section.
- Adding a song appends it to the selected section.
- User can reorder afterward.

## Replace song

Replace song remains in V0.

Acceptance criteria:

- User can replace one song placement with another song.
- Replace changes only the song reference.
- Replace preserves section.
- Replace preserves position.
- Replace preserves set-specific key.
- Replace preserves set-specific notes.
- User can edit key/notes afterward if needed.

## Notes

Set notes and song notes describe a set or song. Standalone notes are rows in the running order.

Standalone notes:

- A note has a short title and optional details. Use it for a reading, welcome, transition or a pre-service cue such as `6:05 pm · Countdown begins`.
- Users can add, edit, remove and reorder notes in Set Detail on mobile and desktop. Use **Add note** for a new row.
- At set level, notes share an order with sections. Within a section, notes share an order with songs. Reordering moves a note within its current list. The first row cannot move up and the last row cannot move down.
- Users can create a note in either place. Moving an existing note to another section or between set and section level is out of scope for V0.
- Copying or duplicating a set preserves note text and order. Standalone notes are excluded from song counts and play history.

Set notes:

- Apply to the whole set.
- Included in copied set text.

Song notes:

- Apply to the song generally.
- Not tied to a specific set.
- Not included in copied set text by default.

Set-specific song notes:

- Apply to one placement of a song in one set.
- Included in copied set text.
- Do not update global song notes.

## Tags

Tags are reusable team-level labels for songs.

Acceptance criteria:

- Trim leading and trailing whitespace and compare names case-insensitively when checking whether a tag already exists in the workspace.
- Users can create tags from song workflows.
- Users can manage tags in Settings.
- Renaming a tag updates it everywhere.
- Deleting a tag removes it from all songs after confirmation.
- Tags are used for filtering and unified search.
- Tags do not apply to sets in V0.

## Resources

Resources are generic titled URLs attached to songs.

Acceptance criteria:

- User can add a resource to a song.
- Resource requires title and URL.
- User can remove a resource.
- Duplicate URLs for the same song are prevented.
- Metadata previews may be fetched/displayed when available.
- Resource types like YouTube, Spotify, Google Drive, chord chart, or lyrics are not required fields in V0.

## Dashboard

Show active sets dated today or later, ordered by date from nearest to furthest. Include one-off events regardless of month. Users can see the event type and date, open a set, create a set or visit the Sets Library. When there are no upcoming sets, show the create action.

## Sets library

Sets Library is for browsing and filtering all sets.

Acceptance criteria:

- Shows active sets. Use Settings → Archive for the archived list.
- Supports filtering by event type.
- Supports filtering by date range.
- Supports sorting by date.
- Allows opening set detail.
- Allows creating a set.
- Allows duplicating a set.

## Songs library

Songs Library is for browsing and managing the song library.

Acceptance criteria:

- Shows active songs. Use Settings → Archive for the archived list.
- Uses the same title-and-tag search as the header search dialog, and supports tag filters.
- Sorts the unfiltered list by title and search results by relevance.
- Shows title, preferred key, tags, last played date and resource or notes indicators.
- Allows opening Song Detail.
- Allows creating a song.
- Allows quick add-to-set directly from list rows/results.

## Search

The header search dialog and Songs Library share the same song search. Both match titles and tags, show matching tags when relevant, and allow users to open Song Detail or add a song to a set. Search and add or replace pickers show active songs. Find sets through the Sets Library.

## Song detail

Song Detail is the song profile and history page.

Acceptance criteria:

- Shows song title.
- Allows editing song title.
- Shows preferred key.
- Allows editing preferred key.
- Shows tags.
- Allows adding/removing tags.
- Shows song notes.
- Allows editing song notes.
- Shows resources.
- Allows adding/removing resources.
- Shows archived banner if archived.
- Allows archive and restore. Permanent deletion is available in Settings → Archive.
- Shows last played date based only on past/today sets.
- Shows usage timeline.
- Shows scheduled uses in active future sets separately from history.
- Multiple appearances in one set appear as separate usage entries.

Usage timeline entry includes:

- Date
- Event type
- Key used
- Section where song appeared
- Link to set if available

## Last played and usage history

Use the workspace’s local calendar date for upcoming lists, usage history and deletion. Suggest a time zone from the browser during setup and let the owner confirm or change it.

- **Last played** is the latest set date on or before today with a placement for that song. This is inferred from the set date. A set scheduled later today can appear in both Upcoming and history.
- Each placement has its own history entry. Archived sets dated today or earlier still count, with an archived label. An archived future set is not a scheduled use.
- Show future placements in active sets separately as scheduled uses.

## Archive and delete rules

Owners and admins archive songs and sets from their usual menus. After archiving, offer **Undo** and **View archive**. Archived items stay accessible from existing links and history, with an archived banner and a restore action.

Settings → Archive lists archived songs and sets. Owners and admins can restore or permanently delete one item at a time. Leave bulk deletion for later.

Before deleting an archived song, show the sets that use it, link to them, and distinguish past and current-day uses from future uses. The confirmation explains what deletion will do:

- Remove the song from the library and from future sets, including archived future sets.
- Preserve the title, placement key, placement notes and order in sets dated today or earlier. The row stays readable and copies with the set. Show that the song was removed from the library where the song link would normally appear.
- Apply the changes together. The owner or admin can cancel and leave the song archived if an upcoming set still needs it.

Deleting an archived set removes its placements and their song usage history. The confirmation explains the effect on history for sets dated today or earlier.

## Duplicate sets

Duplicate set is the V0 workaround for templates.

Acceptance criteria:

- User can duplicate an existing set.
- Duplicate flow asks for new date.
- Duplicate flow asks for new event type.
- Set notes start blank. The user can enter new notes for the copy, including the new roster.
- Duplicate preserves sections.
- Duplicate preserves songs.
- Duplicate preserves section order.
- Duplicate preserves song order.
- Duplicate preserves set-specific keys.
- Duplicate preserves set-specific song notes.
- Duplicate preserves standalone notes and their positions in the set and within sections.
- In a future set, flag any historical song row without a library link so the user can replace or remove it. This applies after duplication and after changing a set date. These rows do not count as scheduled song uses.
- Formal reusable templates are out of scope.

## Export and share

V0 supports copy-to-clipboard formatted text.

Acceptance criteria:

- User can copy formatted set text.
- Copied text includes event type and date.
- Copied text includes sections.
- Copied text includes songs and standalone notes in their displayed order, including notes outside sections.
- Copied text includes set-specific keys.
- Copied text includes set-specific song notes.
- Copied text includes set notes.
- Copied text does not include global song notes by default.
- Shareable links are out of scope for V0.

Example format:

```text
Candlelight Service - December 24

Welcome: Invite everyone to stay seated.

Full Band
1. Such An Awesome God - Key: A
Scripture: Luke 2:1–7
2. I Love You Lord / What A Beautiful Name - Key: G
   Note: Start with chorus, keys only first verse.

Transition: Allow time for the readers to return to their seats.

Prayer
3. Draw Me Close To You

Set Notes
Keep ministry time flexible after the second song.
```

## Mobile and desktop requirements

At a 390 px viewport and on desktop, a leader can create a set, add sections, songs and notes, reorder the plan, duplicate it and copy the result. The mobile flow works without horizontal scrolling, hover or dragging. Provide button or menu controls for moving songs, sections and notes.

## Pilot import strategy

V0 does not include self-serve import UI.

Acceptance criteria:

- Users can manually create songs.
- Users can quick-create songs during set planning.
- Pilot churches may receive admin-assisted database seeding from an externally prepared list.
- Self-serve CSV or Planning Center import is deferred.

## Data model changes needed

Likely V0 changes:

- Store the workspace time zone and use one workspace-local date rule for upcoming sets, play history and deletion.
- Allow repeated workspace display names. Keep any existing identifiers required by the schema while V0 routes use workspace IDs.
- Enforce active-set uniqueness by workspace, event type and date for create, edit, duplicate and restore. Check existing data for conflicts before adding the rule.
- Scope event and section type name uniqueness to each workspace so every new workspace can receive its own defaults.
- Check existing tags for conflicts before enforcing workspace-scoped uniqueness on trimmed, case-insensitive names.
- Store the song title and placement details needed to keep historical rows readable after library deletion. Keep future references and library deletion consistent if cleanup fails.
- Support standalone notes at set and section level with shared ordering alongside sections or songs respectively.
- Keep `songs.tempo` hidden/unused.
- Consider normalized-name fields or indexes for duplicate song detection.
- Create the workspace, owner membership and workspace defaults in one server-side operation. Check server-side workspace permissions for owner and admin actions.

## Build order

Set Detail, Song Detail, set duplication and the header search dialog are already in place. The current dashboard lists sets. The two libraries, Settings → Archive, standalone notes and copy-to-clipboard still need their V0 workflows.

1. Verify new owners can manage their workspace and establish the shared date rule.
2. Build the standalone note and copy flows on Set Detail. Make duplication preserve the running order.
3. Build the Sets Library and the upcoming dashboard, then finish the Songs Library and archive workflows.

## Success criteria

A newly onboarded owner can create a candlelight set, add existing and new songs, put a reading between songs and a cue between sections, and record the roster in set notes. On mobile, they can reorder the plan without dragging and copy it into another app. The copied text follows the displayed order. A duplicate keeps that order and the placement details, with blank set notes ready for the new roster.

A leader can find an upcoming one-off set from the dashboard or Sets Library, and find songs by title or tag from the shared search. They can see each song’s key, notes, tags, resources and usage in Song Detail.

The archive flow passes when an owner can restore an archived song or set, and can delete an archived song used in both a future and a past set. The confirmation shows both sets. The future placement is removed, and the past placement stays readable and can be copied with the set.

## Pilot questions

- Check whether pilot churches need different plans for multiple services of the same event type on one day.
- Confirm how pilot support will handle data deletion and assisted song seeding before onboarding churches.
- Verify whether a pilot leader can plan and share their services using Sanbi, including one with readings and transitions.

The [design exploration brief](docs/sanbi-design-exploration.md) records the earlier mockup ideas.
