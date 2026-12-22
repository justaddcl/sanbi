# Sanbi design exploration

This is the original mockup brief. Its screen and navigation ideas are exploratory. See the [Sanbi V0 PRD](../PRD_V0.md) for current product requirements.

## Design objective

Create high-fidelity product mockups for Sanbi that explore strong visual and interaction directions for a logged-in SaaS worship planning app.

The design should help evaluate:

- Mobile-first set planning.
- Clear dashboard planning hierarchy.
- Calm song-library management.
- Tactile and efficient set editing.
- Warm, human product personality without church cliches.

## Phase 1 exploration deliverable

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

## Required app shell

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

## Required product screens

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

## Visual personality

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

## Content rules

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

## Layout quality bar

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

## Recommended direction to explore first

Strongest likely direction: **Planning Desk / Set Builder Hybrid**

Reason:

- Sanbi's most important workflow is building a set, not viewing metrics.
- A document-like planning surface fits worship planning naturally.
- A right rail/inspector can support song history, notes, and resources on desktop.
- Mobile can collapse into a focused linear builder.
- It avoids generic SaaS dashboards while keeping the product obvious.
