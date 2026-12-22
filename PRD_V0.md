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
- Team archive and reactivation flow.
- Event type management.
- Event type categories.
- Set section type management.
- Tag management.
- Dashboard for upcoming favorite event sets.
- Sets Library with filters.
- Set Detail builder.
- Songs Library with quick add-to-set action.
- Song Detail with notes, tags, resources, and usage history.
- Unified song search across titles and tags.
- Create, archive, unarchive, delete, and duplicate sets.
- Create, archive, unarchive, delete, favorite, and manage songs.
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
- Team archive history or switching between archived teams.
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
- No custom Sanbi account-management UI is required in V0 beyond access to Clerk.

## Organization and onboarding

Sanbi supports many organizations globally, but a V0 user may only belong to one active organization/team.

Acceptance criteria:

- If a signed-in user has no team, redirect them to create a team.
- User must create a team before accessing Dashboard, Sets, Songs, Search, or Settings.
- Team creator becomes the organization owner.
- V0 exposes no member management or role management UI.
- User-facing URLs prefer organization slug when available.
- If no usable slug exists, URLs may fall back to organization UUID.
- Team name appears in the app shell as normal workspace context.

Example routes:

- `/example-church`
- `/example-church/sets`
- `/example-church/sets/:setId`
- `/example-church/songs`
- `/example-church/songs/:songId`
- `/example-church/search`
- `/example-church/settings`

## Team archive and deletion

Archive a workspace before permanently deleting it.

Acceptance criteria:

- User can archive their team from Settings.
- If the user has an archived team and no active team, they see a recovery gate after login.
- Recovery gate requires user to reactivate or permanently delete the archived team before creating another team.
- Archiving a team preserves all team data.
- Only the workspace owner can archive, reactivate or permanently delete the workspace.
- Workspace deletion has its own confirmation in Workspace settings or the archive recovery screen. It explains that all workspace-owned data will be removed, including set history.
- The archive recovery screen gives the owner access to recovery actions. Planning pages stay unavailable until the workspace is reactivated.
- If workspace cleanup fails, keep the workspace archived and let the owner retry.
- Resolve the owned workspace before completing account deletion so workspace data always has an owner or is removed.

## Settings

V0 Settings should be useful but not expansive.

Settings sections:

- Workspace
- Archive
- Event Types
- Set Section Types
- Tags
- Account danger actions or account-management entry point

Workspace settings:

- Rename team.
- Change slug if available.
- Archive team.
- Permanently delete team.
- Delete own account after resolving workspace data.

Event type settings:

- Create event type.
- Rename event type.
- Keep event type names unique within each workspace.
- Change event type category.
- No event type archive in V0.

Set section type settings:

- Create section type.
- Rename section type.
- Keep section type names unique within each workspace.
- Delete section type only if unused.
- Block deletion if used by existing set sections.

Tag settings:

- Create tag.
- Rename tag.
- Delete tag with confirmation.
- Tags are unique and normalized case-insensitively per team.
- Deleting a tag removes it from songs.

## Event types

Sets are defined by event type plus date. Sets do not have custom names in V0.

Default event types for new teams:

- `Sunday Service`
- `Team Meeting`

Event type categories:

- V0 has two categories.
- Working labels are `Favorite Events` and `Additional Events`.
- Final copy may change.
- Favorite/standard event types are recurring/high-priority planning objects.
- Additional/special event types are seasonal, ad-hoc, retreat, worship night, series, or occasional events.
- New user-created event types default to the additional/special category.
- Users can move event types between categories.

Acceptance criteria:

- User can create new event types.
- User can rename default or custom event types.
- User can recategorize event types.
- Event type category drives Dashboard prominence.
- Event type category helps filtering and organization.
- Event type category does not change permissions, recurrence, templates, or analytics in V0.

## Sets

A set is identified by event type plus date.

Acceptance criteria:

- Set has event type.
- Set has date.
- Set has optional set notes.
- Set has archived state.
- Set can be empty.
- Set can have zero sections and zero songs.
- Newly created set starts blank.
- Active sets are unique by team, event type, and date.
- Archived sets are excluded from active uniqueness.
- User can archive and restore a set. If an active set has the same event type and date, keep the original archived and let the user choose another event type or date before restoring it.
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

- Song titles are normalized for duplicate detection.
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
- Favorite status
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
- At set level, notes share an order with sections. Within a section, notes share an order with songs. Users can move a note independently of the rows around it.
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

- Tags are unique case-insensitively per team.
- Tags are normalized.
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

Dashboard is the planning home base.

Dashboard V0 behavior:

- Show the next upcoming set for each favorite event type.
- Default favorite event types are `Sunday Service` and `Team Meeting`.
- Dashboard category behavior is user-managed, not hardcoded.
- Show current-month additional/special sets in a secondary area.
- If no upcoming favorite set exists, show an empty/create prompt.
- Dashboard does not include full set editing.
- Dashboard includes a clear primary action to create a set.
- Dashboard includes obvious navigation into sets.

Acceptance criteria:

- User sees upcoming favorite event sets after login.
- User can open an upcoming set.
- User can create a missing set from an empty prompt.
- User can see event date, event type, song count, sections, songs, and keys when available.
- Dashboard shows lightweight readiness cues.
- Dashboard does not require recurrence rules in V0.

Readiness cues:

- Set with no songs or standalone notes.
- Section with no songs or standalone notes.
- Missing keys.
- Favorite event with no upcoming set.

## Sets library

Sets Library is for browsing and filtering all sets.

Acceptance criteria:

- Shows active/non-archived sets by default.
- Archived sets are hidden unless explicitly requested.
- Supports filtering by event type.
- Supports filtering by date range.
- Supports sorting by date.
- Allows opening set detail.
- Allows creating a set.
- Allows duplicating a set.
- May include an archive action.

## Songs library

Songs Library is for browsing and managing the song library.

Acceptance criteria:

- Shows active/non-archived songs by default.
- Archived songs are hidden unless explicitly requested.
- Supports search by song title.
- Supports filtering by tags.
- Supports sorting where feasible.
- Shows title, preferred key, tags, last played date, favorite state, and resource/notes indicators.
- Allows opening Song Detail.
- Allows creating a song.
- Allows quick add-to-set directly from list rows/results.
- Allows favorite/unfavorite if surfaced.
- May include an archive action.

## Search

V0 global search is song-focused.

Acceptance criteria:

- One unified search input searches song titles and tags.
- Results show match context.
- Results can indicate title match or tag match.
- Results allow opening Song Detail.
- Results allow adding song to a set.
- Sets are not part of global search in V0.
- Sets are found through Sets Library filters.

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
- Shows favorite state.
- Allows favorite/unfavorite.
- Shows archived banner if archived.
- Allows archive and restore. Permanent deletion is available in Settings → Archive.
- Shows last played date based only on past/today sets.
- Shows usage timeline.
- Shows future scheduled uses separately or clearly worded as future usage if present.
- Multiple appearances in one set appear as separate usage entries.

Usage timeline entry includes:

- Date
- Event type
- Key used
- Section where song appeared
- Link to set if available

## Last played and usage history

Last played:

- Based only on sets dated today or earlier.
- Future scheduled sets do not count as last played.

Usage history:

- Each song placement is shown separately.
- Multiple placements in one set are shown separately.
- Future scheduled uses can appear if clearly worded as future usage.

## Archive and delete rules

Owners and admins archive songs and sets from their usual menus. After archiving, offer **Undo** and **View archive**. Archived items stay accessible from existing links or history where appropriate, with an archived banner and a restore action.

Settings → Archive lists archived songs and sets. Owners and admins can restore or permanently delete one item at a time. Leave bulk deletion for later.

Before deleting an archived song, show the sets that use it, link to them, and distinguish past and current-day uses from future uses. The confirmation explains what deletion will do:

- Remove the song from the library and from future sets, including archived future sets.
- Preserve the title, placement key, placement notes and order in sets dated today or earlier. The row stays readable and copies with the set. Show that the song was removed from the library where the song link would normally appear.
- Apply the changes together. The owner or admin can cancel and leave the song archived if an upcoming set still needs it.

Deleting an archived set removes its placements and their song usage history. The confirmation explains the effect on history for sets dated today or earlier. Workspace deletion follows the separate recovery and deletion flow in Workspace settings.

## Duplicate sets

Duplicate set is the V0 workaround for templates.

Acceptance criteria:

- User can duplicate an existing set.
- Duplicate flow asks for new date.
- Duplicate flow asks for new event type.
- Duplicate flow allows optional notes.
- Duplicate preserves sections.
- Duplicate preserves songs.
- Duplicate preserves section order.
- Duplicate preserves song order.
- Duplicate preserves set-specific keys.
- Duplicate preserves set-specific song notes.
- Duplicate preserves standalone notes and their positions in the set and within sections.
- If the original includes a historical row for a deleted song, flag it in the copy so the user can replace or remove it. The copied row does not count as a scheduled song use.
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

Prayer
3. Draw Me Close To You - Key: C

Set Notes
Keep ministry time flexible after the second song.
```

## Mobile and desktop requirements

Mobile and desktop are equally important for V0.

Acceptance criteria:

- Dashboard works well on mobile and desktop.
- Set Detail works well on mobile and desktop.
- Song Detail works well on mobile and desktop.
- Sets Library works well on mobile and desktop.
- Songs Library works well on mobile and desktop.
- Search works well on mobile and desktop.
- Settings works well on mobile and desktop.
- Reordering is usable without drag-and-drop.
- All core workflows are possible on mobile.
- Desktop may offer richer density and drag-and-drop affordances.

## Pilot import strategy

V0 does not include self-serve import UI.

Acceptance criteria:

- Users can manually create songs.
- Users can quick-create songs during set planning.
- Pilot churches may receive admin-assisted database seeding from an externally prepared list.
- Self-serve CSV or Planning Center import is deferred.

## Data model changes needed

Likely V0 changes:

- Add organization archive state, such as `archivedAt`.
- Add event type category behaviour for dashboard grouping and filtering. Check whether the existing favourite flag can represent the two categories.
- Enforce active-set uniqueness by workspace, event type and date for create, edit, duplicate and restore. Check existing data for conflicts before adding the rule.
- Scope event and section type name uniqueness to each workspace so every new workspace can receive its own defaults.
- Add case-insensitive/normalized uniqueness for tags.
- Support slug-based organization lookup with UUID fallback.
- Store the song title and placement details needed to keep historical rows readable after library deletion. Keep future references and library deletion consistent if cleanup fails.
- Support standalone notes at set and section level with shared ordering alongside sections or songs respectively.
- Keep `songs.tempo` hidden/unused.
- Consider normalized-name fields or indexes for duplicate song detection.
- Create workspace-owned default event types and section types during onboarding.

## Success criteria

V0 succeeds if a worship leader can:

- Create an account.
- Create a team.
- Create a set.
- Open an upcoming set from Dashboard.
- Add sections to a set.
- Add songs to a set.
- Quick-create a song while building a set.
- Reorder songs and sections.
- Set song keys for a set.
- Add set notes and set-specific song notes.
- Search the song library by title or tag.
- Add a song to a set from search/library.
- View a song's preferred key, notes, resources, tags, and usage history.
- Build and copy a candlelight running order with songs, readings between songs, and cues between sections. The same sequence survives reordering and duplication.
- Use the app effectively on mobile and desktop.

## Design exploration appendix

The mockup exercise below explores design options. The product requirements above define V0 acceptance.

### Design objective

Create high-fidelity product mockups for Sanbi that explore strong visual and interaction directions for a logged-in SaaS worship planning app.

The design should help evaluate:

- Mobile-first set planning.
- Clear dashboard planning hierarchy.
- Calm song-library management.
- Tactile and efficient set editing.
- Warm, human product personality without church cliches.

### Phase 1 exploration deliverable

Create three distinct design directions.

Each direction must include:

- Dashboard mobile
- Dashboard desktop
- Set Detail mobile
- Set Detail desktop
- Song Detail mobile
- Song Detail desktop
- Direction name
- One-sentence concept
- Visual language
- Typography personality
- Color system
- Layout system
- Navigation model
- Interaction personality
- Mobile adaptation notes
- Strengths
- Tradeoffs
- Visual QA notes
- Recommendation for strongest direction

Phase 1 does not need every modal or every V0 screen.

After choosing one direction, expand into:

- Dashboard
- Sets Library
- Set Detail
- Songs Library
- Song Detail
- Search
- Settings
- Create set flow
- Create song flow
- Add song to set flow
- Replace song flow
- Duplicate set flow
- Resource editing flow
- Archive/delete confirmations
- Team archive/reactivation flow

### Required app shell

Every mockup must show a real app shell.

Desktop shell:

- Persistent left sidebar.
- Sanbi wordmark/logo.
- Current team context such as `Example Church`.
- Dashboard nav item.
- Sets nav item.
- Songs nav item.
- Search nav item.
- Settings utility area.
- User/account affordance.

Mobile shell:

- Mobile-first navigation pattern.
- Dashboard, Sets, Songs, and Search must remain easy to access.
- Settings and account can be secondary.
- Core actions must be tappable.
- Nothing should rely only on hover.

### Required product screens

Dashboard:

- Shows next upcoming set for each favorite event type.
- Shows current-month additional/special sets secondarily.
- Shows missing-set empty prompts.
- Includes create set action.
- Includes readable section/song/key previews.

Set Detail:

- Primary editing workspace.
- Shows event type and date.
- Shows set notes.
- Shows sections.
- Shows songs in order.
- Shows song keys.
- Shows per-song set notes.
- Supports add section.
- Supports add song and add note.
- Supports reordering notes alongside sections or songs.
- Supports replace/remove actions.
- Must work well on mobile.

Song Detail:

- Song profile and history page.
- Shows title, preferred key, tags, notes, resources, favorite state, archived state.
- Shows last played.
- Shows usage timeline.
- Clearly distinguishes future scheduled usage if present.
- Includes add-to-set action.

### Visual personality

Sanbi should combine:

- Linear-like clarity.
- Notion-like approachable organization.
- Teenage Engineering / Native Instruments-inspired tactile personality.
- Warmth and soul without decorative religious imagery.

Avoid:

- Generic KPI dashboards.
- Marketing-site layouts.
- Purple-gradient SaaS cliches.
- Overly rounded card walls.
- Crosses, stained glass, or religious stock imagery.
- Artist, album, BPM, or performance metadata emphasis.
- Dense tables unless strongly justified.

### Content rules

Use Example Church as example team.

Example event types:

- Sunday Service
- Team Meeting
- Good Friday Service
- Candlelight Service
- Retreat AM Session
- Retreat PM Session
- Worship Night

Example sections:

- Full Band
- Prayer
- Lord's Supper
- Ministry Time

Example songs:

- Such An Awesome God
- I Love You Lord / What A Beautiful Name
- Draw Me Close To You
- God Over Everything
- Refuge
- Only Jesus
- Romans 2:4

Example tags:

- Opening
- Prayer
- Lord's Supper
- Response
- Familiar
- New Song
- Acoustic
- High Energy
- Reflective
- Good Friday

Example resources:

- YouTube link
- Spotify link
- Google Drive link
- Chord chart link
- Lyric document link

### Layout quality bar

Every screen must pass visual QA:

- No text overlap.
- No clipped typography.
- No broken borders.
- No controls spilling outside containers.
- Long song titles wrap or truncate gracefully.
- `I Love You Lord / What A Beautiful Name` must fit cleanly.
- Mobile layouts must fit realistic mobile canvas.
- Desktop layouts must fit 1920x1080.
- Primary actions are obvious.
- Interactive elements look tappable/clickable.
- Empty states are useful, not decorative.
- The screen looks like a real product screenshot.

### Recommended direction to explore first

Strongest likely direction: **Planning Desk / Set Builder Hybrid**

Reason:

- Sanbi's most important workflow is building a set, not viewing metrics.
- A document-like planning surface fits worship planning naturally.
- A right rail/inspector can support song history, notes, and resources on desktop.
- Mobile can collapse into a focused linear builder.
- It avoids generic SaaS dashboards while keeping the product obvious.

## Open questions and risks

- Final copy for event type categories is undecided.
- Dashboard missing-set prompts need user feedback after V0.
- Organization slug fallback behavior needs precise routing implementation.
- Team archive/reactivation flow adds schema and onboarding branching.
- The shared song search already matches titles and tags and returns matched tags. Carry that behaviour into the V0 search page and show match context.
- Preserving historical placements after permanent song deletion needs a migration plan for existing sets.
- Admin-assisted song seeding needs an operational process.
- Settings scope is meaningful and should be ticketed carefully to avoid ballooning.
